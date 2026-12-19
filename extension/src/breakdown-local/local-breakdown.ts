import type { CreateChildrenRequest, CreateChildrenResponse, GenerateChildrenRequest, SseChunk } from "@boardmate/shared";
import { checkGeneratorOptions } from "@boardmate/shared/src/childgen-settings";
import type { FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import { collectAnswer } from "@boardmate/shared/src/ai/collect-answer";
import { OpenRouterProvider } from "@boardmate/shared/src/ai/openai-compatible";
import type { AdoCaller } from "@boardmate/shared/src/ai/engine/auth/caller";
import { ADO_NOT_RESPONDING } from "@boardmate/shared/src/ai/engine/ado-fetch";
import { inPageLanguage, unreadable } from "../i18n/en-engine";
import {
  checkCreateRequest,
  checkGenerateRequest,
  childTypePairsAnswer,
  createChildItems,
  prepareBreakdown,
  type BreakdownReads,
  type ChildTypePairsAnswer,
} from "@boardmate/shared/src/ai/engine/breakdown/breakdown";
import { parseSuggestions } from "@boardmate/shared/src/ai/engine/prompts/child-generator-prompt";
import { fetchParentContent } from "@boardmate/shared/src/ai/engine/workitem/parent-context";
import { fetchChildren } from "@boardmate/shared/src/ai/engine/workitem/related-context";
import { TypeDiscoveryService } from "@boardmate/shared/src/ai/engine/workitem/type-discovery";
import type { KeyConnection } from "../ai-connection/connection";
import { classifyForKey } from "../ai-connection/rejected-message";
import { requireAdoUrls, type GetAdoUrls, type HostSession } from "../chat-local/local-tools";
import { defaultFetch, localServices } from "../ai-local/services";

// Break down in the browser (generate children, create children, the child type pairs): the shared engine with the
// user's own token.
// Generating writes nothing; creating only happens after the user picked and confirmed the items.

const AI_TIMEOUT_MS = 120_000;

export interface LocalBreakdownDeps {
  session: HostSession;
  getToken: () => Promise<string>;
  getAdoUrls: GetAdoUrls;
  extensionId: string;
  /** The project's `childgen:<project>` document as stored (enabled pairs and Break down options); undefined = none. */
  readGeneratorDoc: (projectId: string) => Promise<unknown>;
  /** The admin's field roles; null = none saved. */
  readFieldRoles: (projectId: string) => Promise<FieldRoleMapping | null>;
  fetchFn?: typeof fetch;
}

interface Bound {
  caller: AdoCaller;
  fetchFn: typeof fetch;
  reads: BreakdownReads;
  discover: () => ReturnType<TypeDiscoveryService["discover"]>;
  readEnabled: () => Promise<ReturnType<typeof enabledOf>>;
}

function enabledOf(doc: unknown) {
  const pairs = (doc as { pairs?: unknown } | null | undefined)?.pairs;
  return Array.isArray(pairs) ? (pairs as NonNullable<Awaited<ReturnType<BreakdownReads["enabledPairs"]>>>) : null;
}

/** Everything bound to the user and the project. Throws on unknown ADO addresses or a failed token. */
async function bind(projectId: string, deps: LocalBreakdownDeps): Promise<Bound> {
  const fetchFn = deps.fetchFn ?? defaultFetch;
  const { session } = deps;
  const urls = await requireAdoUrls(deps.getAdoUrls);
  const caller: AdoCaller = {
    token: await deps.getToken(),
    userId: session.user.id,
    org: { id: session.orgId, name: session.orgName },
    ado: urls,
    extensionId: deps.extensionId,
  };
  const { discovery, fieldRoles: rolesWith } = localServices(fetchFn);
  const fieldRoles = rolesWith(deps.readFieldRoles);
  const ado = { token: caller.token, projectId, adoBaseUrl: caller.ado.ado, fetchFn };
  const discover = () => discovery.discover(projectId, caller);
  const readEnabled = async () => enabledOf(await deps.readGeneratorDoc(projectId));
  return {
    caller,
    fetchFn,
    discover,
    readEnabled,
    reads: {
      // No saved pairs = every discovered pair.
      enabledPairs: async () => (await childTypePairsAnswer({ discover, readEnabled })).enabled,
      resolveRole: (type, role) => fieldRoles.resolve(projectId, type, role, caller),
      parent: (id, descriptionRefs) => fetchParentContent(id, { ...ado, ...(descriptionRefs ? { descriptionRefs } : {}) }),
      children: (id) => fetchChildren(id, ado),
      typeCategories: () => discovery.typeCategories(projectId, caller),
      generatorOptions: async () => checkGeneratorOptions(await deps.readGeneratorDoc(projectId)),
    },
  };
}

/** /wit/child-type-pairs: the discovered and enabled pairs, the types' categories and the backlog's explanation. */
export async function localChildTypePairs(projectId: string, deps: LocalBreakdownDeps): Promise<ChildTypePairsAnswer> {
  const b = await bind(projectId, deps);
  const { discovery } = localServices(b.fetchFn);
  return childTypePairsAnswer({
    discover: b.discover,
    readEnabled: b.readEnabled,
    typeCategories: () => discovery.typeCategories(projectId, b.caller),
    backlogInfo: () => discovery.backlogInfo(projectId, b.caller),
  });
}

// The engine's English in the page's language.
const failed = (message: string): SseChunk => ({ type: "error", message: inPageLanguage(message) });

/** The chunks /ai/generate-children would stream. Nothing throws, and nothing is written. */
export async function* localGenerateStream(
  raw: GenerateChildrenRequest,
  deps: LocalBreakdownDeps & { connection: KeyConnection; signal: AbortSignal },
): AsyncIterable<SseChunk> {
  const { connection, signal } = deps;
  const body = checkGenerateRequest(raw);
  if (!body) {
    yield failed("invalid request");
    return;
  }
  let prepared: Awaited<ReturnType<typeof prepareBreakdown>>;
  let fetchFn: typeof fetch;
  try {
    const b = await bind(body.projectId, deps);
    fetchFn = b.fetchFn;
    prepared = await prepareBreakdown(body, b.reads, globalThis.__bmLang ?? "en");
  } catch {
    if (!signal.aborted) yield failed(ADO_NOT_RESPONDING);
    return;
  }
  if (!prepared.ok) {
    yield failed(prepared.error);
    return;
  }
  if (signal.aborted) return;
  const { messages, existing, maxSuggestions } = prepared;
  if (existing.length > 0) yield { type: "existing", existing };
  yield { type: "status", text: "Generating suggestions…" };
  // One model per connection, so no retry one level up: an answer that can't be parsed asks the user to try again.
  const provider = new OpenRouterProvider({ apiKey: connection.apiKey, baseUrl: connection.baseUrl, auth: connection.auth, name: connection.provider, fetchFn });
  const answer = await collectAnswer(provider, messages, { model: connection.model, signal, timeoutMs: AI_TIMEOUT_MS });
  if (signal.aborted) return;
  if (answer.error !== undefined) {
    yield { type: "error", ...classifyForKey(answer.error, connection.source, connection.apiKey !== "") };
    return;
  }
  const suggestions = parseSuggestions(answer.raw, maxSuggestions);
  if (!suggestions) {
    yield { type: "error", message: unreadable("unreadable.breakdown") };
    return;
  }
  yield { type: "suggestions", suggestions };
  yield { type: "done" };
}

/** /wit/create-children: creates the chosen children. Throws with the reason on a refusal. */
export async function localCreateChildren(raw: CreateChildrenRequest, deps: LocalBreakdownDeps): Promise<CreateChildrenResponse> {
  const body = checkCreateRequest(raw);
  if ("ok" in body) throw new Error(inPageLanguage(body.error));
  const b = await bind(body.projectId, deps);
  const done = await createChildItems(body, b.reads, { token: b.caller.token, projectId: body.projectId, adoBaseUrl: b.caller.ado.ado, fetchFn: b.fetchFn });
  if (!done.ok) throw new Error(inPageLanguage(done.error));
  return { results: done.results.map((r) => (r.error === undefined ? r : { ...r, error: inPageLanguage(r.error) })) };
}
