import type { InsightsReport, InsightsRulesResponse, InsightsSettings } from "@boardmate/shared/src/insights";
import type { FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import { collectAnswer } from "@boardmate/shared/src/ai/collect-answer";
import { OpenRouterProvider } from "@boardmate/shared/src/ai/openai-compatible";
import type { AdoCaller } from "@boardmate/shared/src/ai/engine/auth/caller";
import { readInsightsContext } from "@boardmate/shared/src/ai/engine/insights/context-reader";
import { analysisMessages, checkInsightsTarget, planAnalysis, prepareInsights, rulesAnswer, type InsightsReads } from "@boardmate/shared/src/ai/engine/insights/insights-run";
import { readInsightsItem } from "@boardmate/shared/src/ai/engine/insights/item-reader";
import type { KeyConnection } from "../ai-connection/connection";
import { classifyForKey } from "../ai-connection/rejected-message";
import { defaultFetch, localServices } from "../ai-local/services";
import { requireAdoUrls, type GetAdoUrls, type HostSession } from "../chat-local/local-tools";
import { inPageLanguage, unreadable } from "../i18n/en-engine";

// Insights in the browser (the rule checks, then the AI checks): the shared engine with the user's own token. Read only.

const AI_TIMEOUT_MS = 120_000;

export interface LocalInsightsDeps {
  session: HostSession;
  getToken: () => Promise<string>;
  getAdoUrls: GetAdoUrls;
  extensionId: string;
  readSettings: (projectId: string) => Promise<InsightsSettings>;
  readFieldRoles: (projectId: string) => Promise<FieldRoleMapping | null>;
  readProjectContext: (projectId: string) => Promise<string>;
  fetchFn?: typeof fetch;
}

/** An error with its message and an optional code. */
const fail = (message: string, code?: string) => Object.assign(new Error(message), code ? { code } : {});

async function bind(projectId: string, deps: LocalInsightsDeps): Promise<{ caller: AdoCaller; fetchFn: typeof fetch; reads: InsightsReads }> {
  const fetchFn = deps.fetchFn ?? defaultFetch;
  const { session } = deps;
  const ado = await requireAdoUrls(deps.getAdoUrls);
  const caller: AdoCaller = {
    token: await deps.getToken(),
    userId: session.user.id,
    org: { id: session.orgId, name: session.orgName },
    ado,
    extensionId: deps.extensionId,
  };
  const { discovery, typeFields, appearance, fieldRoles } = localServices(fetchFn);
  const roles = fieldRoles(deps.readFieldRoles);
  return {
    caller,
    fetchFn,
    reads: {
      settings: () => deps.readSettings(projectId),
      item: (id) =>
        readInsightsItem(projectId, id, caller.token, caller.userId, {
          adoBaseUrl: caller.ado.ado,
          fetchFn,
          resolveRole: (type, role) => roles.resolve(projectId, type, role, caller),
          typeFieldRefs: async (type) => {
            const fields = await typeFields.forType(projectId, type, caller);
            return fields ? new Set(fields.map((f) => f.refName)) : null;
          },
          stateCategory: async (type, state) => (await appearance.stateCategories(projectId, caller))?.get(type)?.[state] ?? null,
          typeCategory: async (type) => {
            const categories = await discovery.typeCategories(projectId, caller);
            return Object.hasOwn(categories, type) ? categories[type]! : null;
          },
        }),
    },
  };
}

async function prepared(projectId: string, workItemId: number, deps: LocalInsightsDeps) {
  const t = checkInsightsTarget(projectId, workItemId);
  if (!t) throw fail("projectId or workItemId is missing or invalid");
  const b = await bind(projectId, deps);
  const ready = await prepareInsights(t, b.reads);
  if (!ready.ok) throw fail(inPageLanguage(ready.error));
  return { ...b, ...ready };
}

/** The rule checks (no AI); any error gives null. */
export async function localInsightsRules(projectId: string, workItemId: number, deps: LocalInsightsDeps): Promise<InsightsRulesResponse | null> {
  try {
    const { item, settings } = await prepared(projectId, workItemId, deps);
    return rulesAnswer(item, settings);
  } catch {
    return null;
  }
}

/** The rule and AI checks. Errors are thrown with their text; the AI's own errors carry its code. */
export async function localAnalyzeInsights(
  projectId: string,
  workItemId: number,
  deps: LocalInsightsDeps & { connection: KeyConnection; signal?: AbortSignal },
): Promise<InsightsReport> {
  const { connection } = deps;
  const { item, settings, caller, fetchFn } = await prepared(projectId, workItemId, deps);
  const plan = planAnalysis(item, settings);
  // No AI checks turned on: no model request, only the rule checks.
  if (plan.aiChecks.length === 0) return plan.report({ results: [], decisions: [], questions: [] });
  const { messages, check } = await analysisMessages(plan, {
    context: (it) => readInsightsContext(projectId, it, caller.token, { adoBaseUrl: caller.ado.ado, fetchFn }),
    projectContext: () => deps.readProjectContext(projectId),
  }, globalThis.__bmLang ?? "en");
  // One model per connection, so no retry one level up: an answer that can't be parsed asks the user to try again.
  const provider = new OpenRouterProvider({ apiKey: connection.apiKey, baseUrl: connection.baseUrl, auth: connection.auth, name: connection.provider, fetchFn });
  const answer = await collectAnswer(provider, messages, { model: connection.model, timeoutMs: AI_TIMEOUT_MS, signal: deps.signal ?? new AbortController().signal });
  if (answer.error !== undefined) {
    const failure = classifyForKey(answer.error, connection.source, connection.apiKey !== "");
    throw fail(failure.message, failure.code);
  }
  const parsed = check(answer.raw);
  if (!parsed) throw fail(unreadable("unreadable.insights"));
  return plan.report(parsed);
}
