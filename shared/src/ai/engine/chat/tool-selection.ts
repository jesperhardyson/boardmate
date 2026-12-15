import type { ClientFeature, DocCapabilities } from "@boardmate/shared";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { DIFF_TOOL_NAMES, FILE_TOOL_NAMES, PR_TOOL_NAMES } from "./code-tools";
import { PIPELINE_TOOL_NAMES } from "./pipeline-tools";
import { REACH_PROPOSAL_TOOL_NAMES } from "./reach-tools";
import { TEST_PLAN_TOOL_NAMES } from "./test-plan-tools";
import { ANALYTICS_TOOL_NAMES, GIT_HISTORY_TOOL_NAMES, INSIGHT_PROPOSAL_TOOL_NAMES } from "./insight-tools";

/** Documentation tools (wiki and md in repos). Require the client capability "sources". */
export const DOC_TOOL_NAMES: ReadonlySet<string> = new Set(["search_docs", "get_doc", "list_doc_sources"]);
/** Search in the Azure DevOps documentation (local index). Requires "sources". */
export const ADO_DOCS_TOOL_NAMES: ReadonlySet<string> = new Set(["search_ado_docs", "get_ado_doc"]);
/** Suggestions for a new iteration/area. Require the client capability "create-node". */
export const NODE_TOOL_NAMES: ReadonlySet<string> = new Set(["propose_create_node"]);
/** Custom fields (the field mapping). Require the client capability "custom-fields". */
export const CUSTOM_FIELD_TOOL_NAMES: ReadonlySet<string> = new Set(["list_fields"]);
/** Plans with several steps. Require the client capability "plan". */
export const PLAN_TOOL_NAMES: ReadonlySet<string> = new Set(["propose_plan"]);
export { ANALYTICS_TOOL_NAMES, GIT_HISTORY_TOOL_NAMES, INSIGHT_PROPOSAL_TOOL_NAMES, PIPELINE_TOOL_NAMES, REACH_PROPOSAL_TOOL_NAMES, TEST_PLAN_TOOL_NAMES };

/** The latest user turns this far back decide whether the test plan tools are offered. */
const TESTING_TURNS = 3;
/** Test plans, suites and test cases in any language that spells them with "test" or "suite". */
const TESTING_WORDS = /test|suite/i;

/** True when one of the latest user turns is about testing: only then are the five test plan tools (and their
 * tokens) offered. A follow-up like "add them to that suite" names the suite, or the turn before it named tests. */
export function mentionsTesting(messages: readonly { role: string; content: string }[]): boolean {
  return messages
    .filter((m) => m.role === "user")
    .slice(-TESTING_TURNS)
    .some((m) => TESTING_WORDS.test(m.content));
}

/** True when one of the latest three user turns matches: the gated tools (and their tokens) are only offered then. */
function recentUserTurnsMatch(messages: readonly { role: string; content: string }[], re: RegExp): boolean {
  return messages
    .filter((m) => m.role === "user")
    .slice(-TESTING_TURNS)
    .some((m) => re.test(m.content));
}

/** Sprint history and flow: the Analytics tools. */
const ANALYTICS_WORDS =
  /velocity|burn.?(down|up)|cycle.?time|lead.?time|throughput|flow metric|analytics|sprint history|(past|last|previous|recent) (\d+ )?sprints|trend|forecast|predictab/i;
export const mentionsAnalytics = (messages: readonly { role: string; content: string }[]) => recentUserTurnsMatch(messages, ANALYTICS_WORDS);

/** Writing to the wiki: propose_wiki_page. */
const WIKI_WRITING_WORDS = /wiki|release notes?|decision (log|record)|\bpage\b|documentation/i;
export const mentionsWikiWriting = (messages: readonly { role: string; content: string }[]) => recentUserTurnsMatch(messages, WIKI_WRITING_WORDS);

/** Attached files: get_work_item_attachment. */
const ATTACHMENT_WORDS = /attach|\blogs?\b|\.(txt|log|md|csv|json|xml|ya?ml)\b/i;
export const mentionsAttachments = (messages: readonly { role: string; content: string }[]) => recentUserTurnsMatch(messages, ATTACHMENT_WORDS);

/** Picks the tools sent to the model for this turn. New tools
 * are included only when the client has declared the capability, so an older client gets exactly
 * the tools it has always had. */
export function selectChatTools(
  all: readonly ToolDefinition[],
  opts: {
    features: ReadonlySet<ClientFeature>;
    caps: DocCapabilities;
    adoDocsAvailable: boolean;
    /** The project's enabled code groups (codeToolGroups); without it, no code tools are offered. The pipeline tools
     * (read-only builds and logs) follow code: offered when any code group is on. */
    code?: { pullRequests: boolean; files: boolean; diff: boolean };
    /** The conversation is about testing (mentionsTesting): the test plan tools are offered to "ado-reach" clients. */
    testing?: boolean;
    /** The conversation is about sprint history or flow (mentionsAnalytics): the Analytics tools. */
    analytics?: boolean;
    /** The conversation is about writing to the wiki (mentionsWikiWriting): propose_wiki_page for "ado-insight" clients. */
    wikiWriting?: boolean;
    /** The conversation is about attached files (mentionsAttachments): get_work_item_attachment. */
    attachments?: boolean;
  },
): ToolDefinition[] {
  const { features, caps, adoDocsAvailable } = opts;
  const code = features.has("code") ? opts.code : undefined;
  const sources = features.has("sources");
  const custom = features.has("custom-fields");
  return all.map((t) => (custom && t.name === "propose_field_update" ? withCustomFields(t) : t)).filter((t) => {
    if (DOC_TOOL_NAMES.has(t.name)) return sources && (caps.wiki || caps.repoDocs);
    if (ADO_DOCS_TOOL_NAMES.has(t.name)) return sources && caps.adoDocs && adoDocsAvailable;
    if (NODE_TOOL_NAMES.has(t.name)) return features.has("create-node");
    if (CUSTOM_FIELD_TOOL_NAMES.has(t.name)) return features.has("custom-fields");
    if (PLAN_TOOL_NAMES.has(t.name)) return features.has("plan");
    if (PR_TOOL_NAMES.has(t.name)) return code?.pullRequests === true;
    if (DIFF_TOOL_NAMES.has(t.name)) return code?.diff === true;
    if (FILE_TOOL_NAMES.has(t.name)) return code?.files === true;
    if (TEST_PLAN_TOOL_NAMES.has(t.name)) return features.has("ado-reach") && opts.testing === true;
    if (PIPELINE_TOOL_NAMES.has(t.name)) return code !== undefined && (code.pullRequests || code.files || code.diff);
    // Analytics: read tools with text tables (the chart chunk only goes to "ado-insight" clients).
    if (ANALYTICS_TOOL_NAMES.has(t.name)) return opts.analytics === true;
    // The wiki page card: its own chunk type, only "ado-insight" clients with the wiki as a source.
    if (INSIGHT_PROPOSAL_TOOL_NAMES.has(t.name)) return features.has("ado-insight") && sources && caps.wiki && opts.wikiWriting === true;
    if (t.name === "get_pull_request_threads") return code?.pullRequests === true;
    if (GIT_HISTORY_TOOL_NAMES.has(t.name)) return code !== undefined && (code.pullRequests || code.files || code.diff);
    if (t.name === "get_work_item_attachment") return opts.attachments === true;
    // The question card: its own chunk type, only "ask-user" clients render it.
    if (t.name === "ask_user") return features.has("ask-user");
    // Comments and artifact links: own chunk types that only "ado-reach" clients render.
    if (REACH_PROPOSAL_TOOL_NAMES.has(t.name)) return features.has("ado-reach");
    return true;
  });
}

/** Last in propose_field_update for clients without custom fields; replaced with the hint below. */
export const STANDARD_FIELDS_ONLY = "Other fields are not supported.";
export const CUSTOM_FIELDS_HINT =
  "Other fields (including custom ones, e.g. Custom.*): get the work item's fields with list_fields and use ref exactly as given there; " +
  "newValue as text according to the field's kind — pick: one of allowed, number/integer: a number, date: YYYY-MM-DD, " +
  "bool: yes or no, person: uniqueName from find_person; append only for html and multiline.";

/** propose_field_update for clients with "custom-fields": without the field list, with a pointer to list_fields. */
export function withCustomFields(t: ToolDefinition): ToolDefinition {
  const params = t.parameters as { properties?: Record<string, Record<string, unknown>> };
  const field = params.properties?.field;
  const properties = { ...params.properties, field: { type: "string", description: field?.description ?? "Field reference name" } };
  return {
    ...t,
    description: t.description.replace(STANDARD_FIELDS_ONLY, CUSTOM_FIELDS_HINT),
    parameters: { ...t.parameters, properties },
  };
}
