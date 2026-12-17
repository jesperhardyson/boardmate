import type { CompleteRequest, DocCapabilities, SseChunk } from "@boardmate/shared";
import type { AdoCaller } from "@boardmate/shared/src/ai/engine/auth/caller";
import { WikiSource } from "@boardmate/shared/src/ai/engine/docs/wiki-source";
import {
  checkCompleteRequest,
  prepareCompletion,
  sourcesChunk,
  streamCompletion,
  type CompletionReads,
} from "@boardmate/shared/src/ai/engine/prompts/complete-run";
import { readTemplateWikiPages } from "@boardmate/shared/src/ai/engine/prompts/wiki-pages";
import { PromptTemplateReader } from "@boardmate/shared/src/ai/engine/settings/prompt-template-reader";
import { FieldKindService } from "@boardmate/shared/src/ai/engine/workitem/field-types";
import { fetchItemValues } from "@boardmate/shared/src/ai/engine/workitem/item-values";
import { fetchRelatedContext } from "@boardmate/shared/src/ai/engine/workitem/related-context";
import { OpenRouterProvider } from "@boardmate/shared/src/ai/openai-compatible";
import type { KeyConnection } from "../ai-connection/connection";
import { classifyForKey } from "../ai-connection/rejected-message";
import { localToolContext, requireAdoUrls, type GetAdoUrls, type HostSession, type LocalSession } from "../chat-local/local-tools";
import { CONNECTION as T } from "../i18n/en-connection";
import { pushToPull } from "../chat-local/push-to-pull";

// A field suggestion in the browser, from the shared engine. Nothing is written here: the panel shows the suggestion, and the
// user applies it.

const AI_TIMEOUT_MS = 120_000;

/** Where the extension's own settings live, for the template reader (Extension Data over REST). */
export interface ExtensionRef {
  publisherId: string;
  extensionId: string;
}

export interface LocalReadsDeps {
  session: LocalSession;
  extension: ExtensionRef;
  readProjectContext: (projectId: string) => Promise<string>;
  readCapabilities: (projectId: string) => Promise<DocCapabilities>;
  fetchFn?: typeof fetch;
}

const defaultFetch: typeof fetch = (url, init) => fetch(url, init);

// One per page: the field list (30 min) and wiki trees (5 min) are cached per org, user and
// project, never content.
const fieldKinds = new WeakMap<typeof fetch, FieldKindService>();
const wikiSources = new WeakMap<typeof fetch, WikiSource>();
function once<T>(map: WeakMap<typeof fetch, T>, fetchFn: typeof fetch, make: () => T): T {
  let v = map.get(fetchFn);
  if (!v) {
    v = make();
    map.set(fetchFn, v);
  }
  return v;
}

/** The reads of a field suggestion, with the user's own token and the page's ADO addresses. */
export function localCompletionReads(projectId: string, deps: LocalReadsDeps): CompletionReads {
  const fetchFn = deps.fetchFn ?? defaultFetch;
  const ctx = localToolContext(deps.session, projectId, { fetchFn });
  const caller: AdoCaller = {
    token: deps.session.token,
    userId: deps.session.user.id,
    org: { id: deps.session.orgId, name: deps.session.orgName },
    ado: deps.session.adoUrls,
    extensionId: deps.extension.extensionId,
  };
  const related = { token: caller.token, projectId, adoBaseUrl: ctx.adoBaseUrl, fetchFn };
  const templates = new PromptTemplateReader({ fetchFn, ...deps.extension });
  const kinds = once(fieldKinds, fetchFn, () => new FieldKindService({ fetchFn }));
  const wiki = once(wikiSources, fetchFn, () => new WikiSource({ fetchFn }));
  return {
    promptTemplates: () => templates.listResolvedTemplates(projectId, caller),
    projectContext: () => deps.readProjectContext(projectId),
    relatedContext: (workItemId, need) => fetchRelatedContext(workItemId, need, related),
    fieldKind: (refName) => kinds.kind(projectId, caller, refName),
    itemValues: (workItemId, fieldRefs) => fetchItemValues(workItemId, fieldRefs, related),
    wikiPages: (refs) =>
      readTemplateWikiPages(refs, {
        capabilities: () => deps.readCapabilities(projectId),
        read: (ref) => wiki.read(ref, ctx, caller.userId),
      }),
  };
}

export interface LocalCompleteDeps extends Omit<LocalReadsDeps, "session"> {
  connection: KeyConnection;
  getToken: () => Promise<string>;
  getAdoUrls: GetAdoUrls;
  session: HostSession;
  signal: AbortSignal;
}

/** The chunks /ai/complete would stream. An error ends the stream with an error chunk; nothing throws. */
export async function* localCompleteStream(req: CompleteRequest, deps: LocalCompleteDeps): AsyncIterable<SseChunk> {
  const { connection, signal } = deps;
  const checked = checkCompleteRequest(req);
  if (!checked.ok) {
    yield { type: "error", message: checked.error };
    return;
  }
  let prepared: Awaited<ReturnType<typeof prepareCompletion>>;
  try {
    const [token, adoUrls] = await Promise.all([deps.getToken(), requireAdoUrls(deps.getAdoUrls)]);
    prepared = await prepareCompletion(checked, localCompletionReads(req.projectId, { ...deps, session: { ...deps.session, token, adoUrls } }), globalThis.__bmLang ?? "en");
  } catch {
    if (!signal.aborted) yield { type: "error", message: T.contextFailed };
    return;
  }
  if (!prepared.ok) {
    yield { type: "error", message: prepared.error };
    return;
  }
  if (signal.aborted) return;
  const { messages, wiki } = prepared;
  const fetchFn = deps.fetchFn ?? defaultFetch;
  yield* pushToPull<SseChunk>(async (write) => {
    if (wiki) write(sourcesChunk(wiki));
    await streamCompletion({
      provider: new OpenRouterProvider({ apiKey: connection.apiKey, baseUrl: connection.baseUrl, auth: connection.auth, name: connection.provider, fetchFn }),
      messages,
      // One model per connection: no levels in the browser.
      model: connection.model,
      signal,
      timeoutMs: AI_TIMEOUT_MS,
      write,
      classifyError: (error) => classifyForKey(error, connection.source, connection.apiKey !== ""),
    });
  }, signal);
}
