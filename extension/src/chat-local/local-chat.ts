import { DEFAULT_CODE_SETTINGS, DEFAULT_DOC_CAPABILITIES, type ChatRequest, type ClientFeature, type DocCapabilities, type SseChunk, type WorkItemTypeAppearance } from "@boardmate/shared";
import { codeToolGroups, type CodeSettings } from "@boardmate/shared/src/code-settings";
import { CODE_TOOL_NAMES, CODE_TURN_BUDGET_CHARS, newCardKey } from "@boardmate/shared/src/ai/engine/chat/code-tools";
import { newDocBudget } from "@boardmate/shared/src/ai/engine/chat/doc-tools";
import { MAX_TOOL_CALLS, runChatLoop, TYPE_APPEARANCE_TIMEOUT_MS } from "@boardmate/shared/src/ai/engine/chat/chat-loop";
import { buildSystemPrompt } from "@boardmate/shared/src/ai/engine/chat/chat-prompt";
import { buildConversationNote, sanitizeMentionedPeople, sanitizeProjectName, sanitizeRecentRefs, sanitizeSelectedItems } from "@boardmate/shared/src/ai/engine/chat/conversation-note";
import { buildChatMessages, historyLimits } from "@boardmate/shared/src/ai/engine/chat/history-window";
import { normalizeTurns } from "@boardmate/shared/src/ai/engine/chat/normalize-turns";
import { DOC_TOOL_NAMES, GIT_HISTORY_TOOL_NAMES, PIPELINE_TOOL_NAMES, mentionsAnalytics, mentionsAttachments, mentionsTesting, mentionsWikiWriting, selectChatTools } from "@boardmate/shared/src/ai/engine/chat/tool-selection";
import { sanitizeInsightsHelp } from "@boardmate/shared/src/ai/engine/insights/help-rule";
import { CHAT_TOOLS, executeTool } from "@boardmate/shared/src/ai/engine/chat/tools";
import type { DocToolsContext, Reranker, ToolExecContext, ToolResult } from "@boardmate/shared/src/ai/engine/chat/tool-common";
import type { AdoCaller } from "@boardmate/shared/src/ai/engine/auth/caller";
import { settleWithin } from "@boardmate/shared/src/ai/engine/settle-within";
import type { FieldRole, FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import { OpenRouterProvider } from "@boardmate/shared/src/ai/openai-compatible";
import type { KeyConnection } from "../ai-connection/connection";
import { classifyForKey } from "../ai-connection/rejected-message";
import { CONNECTION as T } from "../i18n/en-connection";
import { defaultFetch, localServices } from "../ai-local/services";
import { localDocServices } from "../ai-local/doc-services";
import { localToolContext, requireAdoUrls, type GetAdoUrls } from "./local-tools";
import { pushToPull } from "./push-to-pull";

// One chat turn in the browser: the shared engine with the user's own token. Everything here is limited by the user's
// own Azure DevOps permissions.

/** The tools this version offers. A new tool has to be added here, and run live from the browser first. */
export const LOCAL_CHAT_TOOL_NAMES: ReadonlySet<string> = new Set([
  "get_work_item",
  "get_related_items",
  "search_work_items",
  "list_iterations",
  "get_iteration_summary",
  "list_areas",
  "run_saved_query",
  "get_work_item_comments",
  "get_work_item_history",
  "find_person",
  // The proposals (M4): each is a card, and nothing is written until the user approves it in the card, which then
  // writes with the user's own token from the browser.
  "propose_field_update",
  "list_fields",
  "propose_move_work_items",
  "propose_link",
  "propose_create_work_item",
  "propose_create_node",
  "propose_plan",
  "propose_comment",
  "propose_artifact_link",
  // Test plans: offered only when the conversation is about testing (mentionsTesting).
  "list_test_plans",
  "get_test_suites",
  "list_test_cases",
  "propose_add_test_cases_to_suite",
  "propose_create_test_suite",
  // M4b: the sprint's capacity; sprint history and flow from Analytics (offered when the conversation is about them);
  // an attached text file (offered when the conversation is about attachments); the question card (the hub only).
  "get_sprint_capacity",
  "get_velocity",
  "get_burndown",
  "get_flow_metrics",
  "get_work_item_attachment",
  "ask_user",
  // M5: the project's wiki and the Markdown in its repos (as the project settings allow); a wiki page card (when the
  // conversation is about writing to the wiki); code, pull requests, their history, builds and pipelines (as the code
  // settings allow). The Azure DevOps help (search_ado_docs) needs a local index the browser doesn't have: not offered.
  ...DOC_TOOL_NAMES,
  "propose_wiki_page",
  ...CODE_TOOL_NAMES,
  ...GIT_HISTORY_TOOL_NAMES,
  ...PIPELINE_TOOL_NAMES,
]);

/** The cards the sidebar's chat renders in this version, and "eval-capture": a completed answer names its first tool
 * (turn-tools), which "Save as test question" needs. */
export const LOCAL_CHAT_FEATURES: readonly ClientFeature[] = ["sources", "code", "suggestions", "create-node", "plan", "custom-fields", "item-card", "list-card", "ado-reach", "ado-insight", "eval-capture"];
/** The hub's chat also renders the question card (ask_user). */
export const LOCAL_HUB_CHAT_FEATURES: readonly ClientFeature[] = [...LOCAL_CHAT_FEATURES, "ask-user"];
/** The most a request can ask for: its clientFeatures are kept only when they are in this list. */
const LOCAL_FEATURES: ReadonlySet<ClientFeature> = new Set(LOCAL_HUB_CHAT_FEATURES);

const AI_TIMEOUT_MS = 120_000;

/** No reranker: the search's own order stands. */
const NO_RERANKER: Reranker = { rank: async () => null };

/** A read error turns every project source off (fail closed): content the admin turned off must never
 * reach the model. */
const SOURCES_OFF: DocCapabilities = { wiki: false, adoDocs: false, repoDocs: false };

export interface LocalChatDeps {
  connection: KeyConnection;
  getToken: () => Promise<string>;
  /** The page's ADO addresses (host.ts pageAdoUrls); null stops the turn before any call. */
  getAdoUrls: GetAdoUrls;
  orgName: string;
  orgId: string;
  user: { id: string; displayName?: string; uniqueName?: string };
  readProjectContext: (projectId: string) => Promise<string>;
  /** The admin's field mapping (null or {} = none saved), for the description and acceptance criteria fields. */
  readFieldRoles: (projectId: string) => Promise<FieldRoleMapping | null>;
  /** The project's documentation sources (the settings' capabilities); read only for clients with "sources". */
  readCapabilities: (projectId: string) => Promise<DocCapabilities>;
  /** The project's code settings; read only for clients with "code". */
  readCodeSettings: (projectId: string) => Promise<CodeSettings>;
  signal: AbortSignal;
  fetchFn?: typeof fetch;
}

export async function* localChatStream(req: ChatRequest, deps: LocalChatDeps): AsyncIterable<SseChunk> {
  const { connection, signal } = deps;
  const fetchFn = deps.fetchFn ?? defaultFetch;
  const services = localServices(fetchFn);
  const { projectId } = req;

  // The client's cards (e.g. the sidebar renders no question card), limited to what this version supports.
  const features = new Set((Array.isArray(req.clientFeatures) ? req.clientFeatures : []).filter((f) => LOCAL_FEATURES.has(f)));

  let context: string;
  let caller: AdoCaller;
  let toolCtx: ToolExecContext;
  let caps: DocCapabilities;
  let codeSettings: CodeSettings | null;
  try {
    const urls = await requireAdoUrls(deps.getAdoUrls); // unknown addresses stop the turn before any call
    let token: string;
    // The sources and code settings only for clients that render them; a read error turns them off (fail closed).
    [token, context, caps, codeSettings] = await Promise.all([
      deps.getToken(),
      deps.readProjectContext(projectId),
      features.has("sources") ? deps.readCapabilities(projectId).catch(() => SOURCES_OFF) : Promise.resolve(DEFAULT_DOC_CAPABILITIES),
      features.has("code") ? deps.readCodeSettings(projectId).catch(() => ({ ...DEFAULT_CODE_SETTINGS, enabled: false })) : Promise.resolve(null),
    ]);
    caller = { token, userId: deps.user.id, org: { id: deps.orgId, name: deps.orgName }, ado: urls };
  } catch {
    if (!signal.aborted) yield { type: "error", message: T.contextFailed };
    return;
  }

  let types: WorkItemTypeAppearance[] | undefined;
  let projectName: string | undefined;
  let appearancePending: Promise<WorkItemTypeAppearance[]> | undefined;
  const loadAppearance = (): Promise<WorkItemTypeAppearance[]> => (appearancePending ??= services.appearance.forProject(projectId, caller));
  try {
    // An iteration or area was created in a card since the previous turn: read the paths again.
    if (req.invalidatePaths === true) services.paths.invalidate(projectId, caller);
    // The type appearance once per turn, shared by the conversation note (the project's types) and the loop (icons,
    // type validation). ADO's project name scopes the searches; the client's name is the fallback.
    let adoProjectName: string | null;
    [types, adoProjectName] = await Promise.all([settleWithin(loadAppearance(), TYPE_APPEARANCE_TIMEOUT_MS), services.defaultTeam.projectName(projectId, caller)]);
    projectName = adoProjectName ?? sanitizeProjectName(req.projectName);
  } catch {
    if (!signal.aborted) yield { type: "error", message: T.contextFailed };
    return;
  }
  const fieldRoles = services.fieldRoles(deps.readFieldRoles);

  try {
    toolCtx = {
      ...localToolContext({ token: caller.token, orgName: deps.orgName, orgId: deps.orgId, user: deps.user, adoUrls: caller.ado }, projectId, {
        ...(projectName ? { projectName } : {}),
        signal,
        // The given fetch as it is, so that without one the tools use the page's stable default and its caches.
        ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
      }),
      resolveFieldRole: (type: string, role: FieldRole) => fieldRoles.resolve(projectId, type, role, caller),
      listTextFields: () => fieldRoles.textFields(projectId, caller),
      listTypeFields: (type: string) => services.typeFields.forType(projectId, type, caller),
      listProjectFields: () => services.kinds.fields(projectId, caller),
      listTypePairs: () => services.discovery.knownPairs(projectId, caller),
      listPaths: (kind) => services.paths.forProject(projectId, caller, kind),
      // The sprint summary's closed states; timeout or error → null (the fallback list applies).
      listStateCategories: async () => (await settleWithin(services.appearance.stateCategories(projectId, caller), TYPE_APPEARANCE_TIMEOUT_MS)) ?? null,
    };
  } catch {
    if (!signal.aborted) yield { type: "error", message: T.contextFailed };
    return;
  }

  const codeGroups = codeSettings ? codeToolGroups(codeSettings) : undefined;
  const tools = selectChatTools(CHAT_TOOLS, {
    features,
    caps,
    adoDocsAvailable: false,
    ...(codeGroups ? { code: codeGroups } : {}),
    wikiWriting: mentionsWikiWriting(req.messages),
    testing: mentionsTesting(req.messages),
    analytics: mentionsAnalytics(req.messages),
    attachments: mentionsAttachments(req.messages),
  }).filter((t) => LOCAL_CHAT_TOOL_NAMES.has(t.name));
  const offered = new Set(tools.map((t) => t.name));
  const sources = localDocServices(fetchFn);
  // The documentation tools' sources, only for clients with "sources" (the tools themselves check the capabilities).
  const docs: DocToolsContext | undefined = features.has("sources")
    ? { wiki: sources.wiki, repo: sources.repo, reranker: NO_RERANKER, caps, userId: deps.user.id, budget: newDocBudget() }
    : undefined;
  if (docs) toolCtx.docs = docs;
  // The code tools: the source, the user's call context and the turn's read budget; only when one is offered.
  if (codeSettings && [...CODE_TOOL_NAMES, ...GIT_HISTORY_TOOL_NAMES, ...PIPELINE_TOOL_NAMES].some((n) => offered.has(n))) {
    toolCtx.code = {
      source: sources.code,
      codeCtx: {
        token: caller.token,
        projectId,
        adoBaseUrl: caller.ado.ado,
        searchBaseUrl: caller.ado.search,
        fetchFn: fetchFn,
        signal,
        userId: deps.user.id,
        org: caller.org,
        settings: codeSettings,
      },
      budget: { remaining: CODE_TURN_BUDGET_CHARS },
      newKey: newCardKey,
    };
  }
  // "Help me" in the sidebar's Insights tab: untrusted, sanitized (invalid is dropped).
  const insightsHelp = sanitizeInsightsHelp(req.insightsHelp);

  const history = normalizeTurns(req.messages);
  const { messages } = buildChatMessages({
    systemPrompt: buildSystemPrompt({ offered, features, hasDocs: Boolean(docs), repoDocs: caps.repoDocs, ...(insightsHelp ? { insightsHelp } : {}), defaultLanguage: globalThis.__bmLang ?? "en" }),
    context,
    history,
    limits: historyLimits({}),
    conversationNote: buildConversationNote({
      ...(deps.user.displayName ? { displayName: deps.user.displayName } : {}),
      ...(sanitizeProjectName(req.projectName) ? { projectName: sanitizeProjectName(req.projectName) } : {}),
      ...(typeof req.clientTime === "string" ? { clientTime: req.clientTime } : {}),
      types: Array.isArray(types) ? types.map((t) => t.name) : [],
      recentRefs: sanitizeRecentRefs(req.recentRefs),
      selectedItems: sanitizeSelectedItems(req.selectedItems),
      mentionedPeople: sanitizeMentionedPeople(req.mentionedPeople),
      ...(insightsHelp ? { insightsFinding: insightsHelp } : {}),
      mentionsMe: /(^|\s)@me\b/i.test([...req.messages].reverse().find((m) => m.role === "user")?.content ?? ""),
    }),
  });

  // The loop only knows the offered tools. This holds even if that changes.
  const execute = (name: string, argumentsJson: string, ctx: ToolExecContext): Promise<ToolResult> =>
    LOCAL_CHAT_TOOL_NAMES.has(name) ? executeTool(name, argumentsJson, ctx) : Promise.resolve({ ok: false, content: `Unknown tool: ${name}` });

  yield { type: "meta", contextActive: Boolean(context), model: connection.model };
  yield* pushToPull<SseChunk>(async (write) => {
    await runChatLoop({
      provider: new OpenRouterProvider({ apiKey: connection.apiKey, baseUrl: connection.baseUrl, auth: connection.auth, name: connection.provider, fetchFn }),
      messages,
      model: connection.model,
      signal,
      timeoutMs: AI_TIMEOUT_MS,
      maxToolCalls: MAX_TOOL_CALLS,
      executeTool: execute,
      tools,
      features,
      toolCtx,
      write,
      classifyError: (error) => classifyForKey(error, connection.source, connection.apiKey !== ""),
      typeAppearance: loadAppearance,
      // The note's wait already settled the appearance: timeout or error → null, so the loop doesn't wait again.
      initialAppearance: Array.isArray(types) ? types : null,
      typeStates: (type) => services.appearance.stateNames(projectId, caller, type),
      defaultTeam: () => services.defaultTeam.forProject(projectId, caller),
    });
  }, signal);
}
