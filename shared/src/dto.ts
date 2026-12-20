import type { CustomFieldProposal } from "./custom-fields";
import type { PlanProposal } from "./plan";
import type { WorkItemCard } from "./work-item-card";
import type { CodeCard } from "./code";
import type { InsightsHelp } from "./insights";
import type { ParsedSteps, StepItem } from "./test-steps";
import type { ArtifactLinkProposal, CommentProposal, TestCasesProposal, TestSuiteProposal } from "./reach";
import type { InsightChart, WikiPageProposal } from "./insight";
import type { QuestionCard } from "./ask-user";

export const FEATURES = [
  "description",
  "acceptance",
  "repro",
  "writing-mode",
  "summary",
  "chat",
  "child-generator",
  "review",
  "trial-run",
  "insights",
  "test-steps",
] as const;

export type Feature = (typeof FEATURES)[number];

export interface CompleteRequest {
  projectId: string;
  workItemId: number;
  feature: Feature;
  fieldContent: string;
  adhocPrompt?: string;
  templateId?: string;
  /** Reference name of the field being written (template model v2). */
  target?: string;
  /** Form values for the template's used variables. The key is the variable
   * (`title`) or `field:<ref>`. The engine validates keys and truncates values. */
  values?: Record<string, string>;
  /** Several fields in one run: reference names and display names. The names only go into the input. */
  targets?: CompleteTarget[];
  /** The work item's type, for the templates' type filter. Missing = all templates, as today. */
  type?: string;
  /** Checklist: ids of templates the review may suggest. The engine looks up the titles itself. */
  runnable?: string[];
  /** Test run: the template inline from the editor. The engine validates it. */
  inlineTemplate?: Record<string, unknown>;
  /** The engine reads the template's variables from the work item (the user's token); the Insights dialog has no form. */
  readItemValues?: boolean;
}

export interface CompleteTarget {
  ref: string;
  name: string;
}

export interface ChildSuggestion {
  title: string;
  description: string;
  /** Test steps for a Test Case child (T3): written to Microsoft.VSTS.TCM.Steps when the type has it. */
  steps?: ChildStep[];
}

export interface ChildStep {
  action: string;
  /** "" = an action without an expected result. */
  expected: string;
}

/** At most this many steps per suggested test case. */
export const MAX_CHILD_STEPS = 20;
/** A step's action or expected result, in characters. */
export const MAX_STEP_TEXT = 1000;

export function isValidChildStep(x: unknown): x is ChildStep {
  const o = x as Record<string, unknown> | null;
  return (
    !!o &&
    typeof o === "object" &&
    typeof o.action === "string" &&
    o.action.trim() !== "" &&
    o.action.length <= MAX_STEP_TEXT &&
    typeof o.expected === "string" &&
    o.expected.length <= MAX_STEP_TEXT
  );
}

/** Work item metadata the chat streams to the client so #id can be shown as a card. */
export interface WorkItemRef {
  id: number;
  title: string;
  type: string;
  state: string;
}

/** An iteration or area path from a tool result (e.g.
 * "Project\Sprint 5"). Only exactly these paths become links in the chat. */
export interface PathRef {
  kind: "iteration" | "area";
  path: string;
}

/** Longest path sent/stored (same as in create suggestions). */
export const MAX_PATH_REF_LENGTH = 400;
/** At most this many paths are stored per chat. */
export const MAX_PATH_REFS = 200;

export function isPathRef(x: unknown): x is PathRef {
  if (typeof x !== "object" || x === null) return false;
  const { kind, path } = x as Record<string, unknown>;
  return (
    (kind === "iteration" || kind === "area") &&
    typeof path === "string" &&
    path.trim() !== "" &&
    path.length <= MAX_PATH_REF_LENGTH
  );
}

/** How a work item type looks in the project (ADO's own icon and colors). */
export interface WorkItemTypeAppearance {
  /** Type name, e.g. "Bug". */
  name: string;
  /** "#rrggbb" or null. */
  color: string | null;
  /** "data:image/svg+xml;base64,…" or null. */
  iconDataUri: string | null;
  /** State name → "#rrggbb". */
  states: Record<string, string>;
}

/** The mode in the propose_field_update tool: "replace" = newValue replaces the whole
 * field; "append" = newValue is ONLY the addition (plain text), which is added after
 * the field's current (live-read) value on Apply; "add"/"remove" = a
 * tag is added to / removed from System.Tags. On the wire the modes become different
 * chunk types (see SseChunk), never a field a client could miss. Which
 * modes a field takes is defined in field-proposals.ts. */
export type FieldProposalMode = "replace" | "append" | "add" | "remove";
export const FIELD_PROPOSAL_MODES: readonly FieldProposalMode[] = ["replace", "append", "add", "remove"];

/** The `proposal` chunk: newValue replaces the WHOLE field (unchanged since M1). */
export interface FieldProposal {
  workItemId: number;
  field: string;
  newValue: string;
  /** Only System.State: the type's valid states (at most MAX_ALLOWED_STATES), if known. */
  allowed?: string[];
  /** Only System.AssignedTo with a person (newValue = uniqueName): the person's
   * display name from the project's candidate list. Missing when the assignment is removed. */
  displayName?: string;
}

/** The `field-append` chunk: `addition` is plain text added at the end of
 * the field's live value. A separate chunk type, so an older client that does not know
 * it ignores it instead of writing the addition as a replacement. */
export interface FieldAppendProposal {
  workItemId: number;
  field: string;
  addition: string;
}

/** The `field-tags` chunk: add/remove ONE tag in System.Tags. A separate
 * chunk type, so an older client ignores it. */
export interface FieldTagsProposal {
  workItemId: number;
  tag: string;
  op: "add" | "remove";
}

/** The assistant's suggestion for a new work item. Created only when the user approves. */
export interface CreateProposal {
  /** Work item type, e.g. "Task". */
  type: string;
  /** ≤ MAX_TITLE_LENGTH after trim. */
  title: string;
  /** Plain text; the engine converts it to HTML (like the generator). */
  description?: string;
  acceptanceCriteria?: string;
  parentId?: number;
  /** Full path. */
  iterationPath?: string;
  areaPath?: string;
  /** Set only by the server (the chat's suggestion): the parent's type when the pair parent → type does not exist in
   * the project's backlog hierarchy (e.g. Task under Test Case). The card shows a warning; creating
   * is not blocked and the field is never sent to ADO. Older clients ignore it. */
  unusualParentType?: string;
}

/** GET /ai/project-paths: the project's tree for a kind, and for iterations the default team's sprints. */
export interface ProjectPathsResponse {
  paths: string[];
  current?: string;
  next?: string;
}

export interface CreateWorkItemRequest extends CreateProposal {
  projectId: string;
}

export interface CreateWorkItemResponse {
  id: number;
  title: string;
  type: string;
  state: string;
}

/** A row in `move-proposal`: the work item and its current path. */
export interface MoveProposalItem {
  id: number;
  title: string;
  type: string;
  current: string;
}

/** The `move-proposal` chunk: move several work items to the same iteration/area.
 * A separate chunk type, so an older client ignores it. */
export interface MoveProposal {
  field: string;
  /** The path, checked against the project's paths and in ADO's casing. */
  value: string;
  items: MoveProposalItem[];
}

/** The `link-proposal` chunk: add or remove a link. The relation
 * is on the source (see LINK_RELS). A separate chunk type, so an older client ignores it. */
export interface LinkProposal {
  sourceId: number;
  targetId: number;
  type: "child" | "parent" | "related";
  action: "add" | "remove";
}

export interface SseChunk {
  type:
    | "delta"
    | "done"
    | "error"
    | "status"
    | "proposal"
    | "field-append"
    | "field-tags"
    | "create-proposal"
    | "move-proposal"
    | "link-proposal"
    | "suggestions"
    | "existing"
    | "refs"
    | "paths"
    | "types"
    | "meta"
    | "sources"
    | "node-proposal"
    | "plan-proposal"
    | "field-proposal-v2"
    | "item"
    | "code-card"
    | "turn-tools"
    | "reply-suggestions"
    | "comment-proposal"
    | "artifact-link-proposal"
    | "test-cases-proposal"
    | "test-suite-proposal"
    | "analytics-chart"
    | "wiki-page-proposal"
    | "question-card";
  text?: string;
  message?: string;
  /** `error`: the error code when the AI service did not respond (shared/ai-error.ts); missing for other errors. */
  code?: string;
  /** `error` with the code ai-overloaded: seconds to wait before the next attempt. */
  retryAfter?: number;
  /** `proposal` → FieldProposal (replace); `field-append` → FieldAppendProposal;
   * `field-tags` → FieldTagsProposal. */
  proposal?: FieldProposal | FieldAppendProposal | FieldTagsProposal;
  createProposal?: CreateProposal;
  moveProposal?: MoveProposal;
  linkProposal?: LinkProposal;
  suggestions?: ChildSuggestion[];
  /** `existing`: the parent's existing children in "Break down work item" (duplicate check). */
  existing?: WorkItemRef[];
  refs?: WorkItemRef[];
  /** `paths`: known iteration/area paths (deltas, per turn). */
  paths?: PathRef[];
  /** `paths`: the project's default team (for the sprint board link), at most once
   * per turn, only when an iteration path is sent and the team is known. */
  defaultTeam?: string;
  types?: WorkItemTypeAppearance[];
  /** `sources`: sources the answer is based on (only to clients with "sources"). */
  sources?: SourceRef[];
  /** `sources` from /ai/complete: the template's wiki pages that could not be read. */
  unreadWikiPages?: number;
  /** `node-proposal`: suggestion for a new iteration/area (only to clients with "create-node"). */
  nodeProposal?: NodeProposal;
  /** `field-proposal-v2`: suggestion for a field that is not a standard field (only clients with "custom-fields"). */
  customFieldProposal?: CustomFieldProposal;
  /** `plan-proposal`: a validated plan (shared/plan.ts), only to clients with "plan". */
  planProposal?: PlanProposal;
  /** `item`: the work item card from get_work_item (only to clients with "item-card"). */
  item?: WorkItemCard;
  /** `code-card`: cards for pull requests and code (only to clients with "code") and the work item list
   * (`kind: "wi-list"`, only to clients with "list-card"). */
  codeCard?: CodeCard;
  /** `turn-tools`: the name of the first tool call in the answer's first model round, or null (no tool).
   * Sent before `done`, only to clients with "eval-capture" and only the name (never arguments or results). */
  firstTool?: string | null;
  /** `reply-suggestions`: suggestions for the next question from the answer's last round, before `done` (only to clients with
   * "suggestions"). Separate field name: `suggestions` is the child generator's suggestions. */
  replySuggestions?: string[];
  /** `comment-proposal`, `artifact-link-proposal`, `test-cases-proposal`, `test-suite-proposal` (shared/reach.ts): only to
   * clients with "ado-reach"; the hub's lazy cards check them again. */
  commentProposal?: CommentProposal;
  artifactLinkProposal?: ArtifactLinkProposal;
  testCasesProposal?: TestCasesProposal;
  testSuiteProposal?: TestSuiteProposal;
  /** `analytics-chart` (shared/insight.ts): a compact chart from the Analytics tools; `wiki-page-proposal`: a wiki page
   * to create, replace or append to. Only to clients with "ado-insight"; the lazy cards check them again. */
  chart?: InsightChart;
  wikiPageProposal?: WikiPageProposal;
  /** `question-card`: the assistant's structured questions (ask_user, shared/ask-user.ts), only to clients with "ask-user".
   * The turn ends after it; the client checks it again and sends the answers as the next user message. */
  questionCard?: QuestionCard;
  /** `meta`: true when the team's Project context was included in the answer. */
  contextActive?: boolean;
  /** `meta`: the model id that actually answers (shown in the chat's toolbar). */
  model?: string;
}

export type TypePairRelation = "parent-child" | "tests";

export interface TypePair {
  parentType: string;
  childType: string;
  relation: TypePairRelation;
}

/** ADO's BugsBehavior: bugs are not on the backlog, as requirements or as tasks. */
export type BugsBehavior = "off" | "asRequirements" | "asTasks";

/**
 * Why a type may be missing from the type pairs (`backlog` in `GET /wit/child-type-pairs`, optional):
 * hidden backlog levels and how bugs are handled, from the project's backlog configuration (the default team).
 */
export interface BacklogInfo {
  /** Hidden portfolio and requirement levels with their types. */
  hidden: { level: string; types: string[] }[];
  /** Missing when ADO did not provide a known value. */
  bugsBehavior?: BugsBehavior;
  /** The types in Microsoft.BugCategory (type names are never hardcoded). */
  bugTypes: string[];
}

/** Longest focus text for the child generator (untrusted user text in the prompt). */
export const MAX_FOCUS_LENGTH = 2000;

export interface GenerateChildrenRequest {
  projectId: string;
  parentId: number;
  parentType: string;
  childType: string;
  focus?: string;
}

export interface CreateChildrenRequest {
  projectId: string;
  parentId: number;
  parentType: string;
  childType: string;
  items: ChildSuggestion[];
}

export interface CreateChildResult {
  title: string;
  status: "created" | "failed";
  id?: number;
  error?: string;
}

export interface CreateChildrenResponse {
  results: CreateChildResult[];
}

export const MAX_SUGGESTIONS_PER_GENERATION = 10;
export const MAX_CREATE_BATCH = 20;
/** ADO's limit for System.Title. */
export const MAX_TITLE_LENGTH = 255;

export type ChatRole = "user" | "assistant";

export interface ChatTurn {
  role: ChatRole;
  content: string;
  /** Set by the client on an answer that was interrupted mid-stream (the engine drops
   * these first when the history does not fit) and on a question that was stopped before
   * any answer came (dropped if a new question follows). */
  interrupted?: boolean;
  /** Set by the client on an outcome line it wrote after an approved change: the engine may shorten these first. */
  trace?: boolean;
}

/** Capabilities the client declares in ChatRequest. The engine sends chunks and
 * tools only when the client has declared them. */
export type ClientFeature =
  | "sources"
  | "create-node"
  | "plan"
  | "custom-fields"
  | "item-card"
  | "code"
  | "eval-capture"
  | "suggestions"
  | "list-card"
  | "ado-reach"
  | "ado-insight"
  | "ask-user";
export const CLIENT_FEATURES: readonly ClientFeature[] = [
  "sources",
  "create-node",
  "plan",
  "custom-fields",
  "item-card",
  "code",
  "eval-capture",
  "suggestions",
  "list-card",
  "ado-reach",
  "ado-insight",
  "ask-user",
];
/** At most this many entries in clientFeatures (more is an invalid request). */
export const MAX_CLIENT_FEATURES = 16;

/** A recently mentioned work item (the client's refs map) for the conversation note. */
export interface RecentRef {
  id: number;
  title: string;
  type: string;
}

/** A person the user mentioned with @ in the chat (from find_person: display name and user name). */
export interface PersonRef {
  displayName: string;
  uniqueName: string;
}

/** Caps for ChatRequest.mentionedPeople (the engine sanitizes against them). */
export const MAX_MENTIONED_PEOPLE = 5;
export const MAX_PERSON_DISPLAY_NAME_LENGTH = 120;
export const MAX_PERSON_UNIQUE_NAME_LENGTH = 256;

/** Caps for ChatRequest.recentRefs/projectName (the engine sanitizes against them). */
export const MAX_RECENT_REFS = 5;
export const MAX_RECENT_REF_TITLE_LENGTH = 120;
export const MAX_RECENT_REF_TYPE_LENGTH = 60;
export const MAX_PROJECT_NAME_LENGTH = 128;
/** Cap for ChatRequest.selectedItems (the Boardmate sidebar opened on several selected work items). */
export const MAX_SELECTED_ITEMS = 20;

export interface ChatRequest {
  projectId: string;
  messages: ChatTurn[];
  clientFeatures?: ClientFeature[];
  /** Set by the client on the first call after an iteration/area has been
   * created: the engine then clears the user's path cache for the project. */
  invalidatePaths?: boolean;
  /** The most recently mentioned work items (#id in the turns), newest first, at most 5, so that
   * "it"/"that one" can be resolved. Untrusted: the engine sanitizes (drops invalid
   * entries, never 400) and puts them in the latest user turn, never in system. Optional. */
  recentRefs?: RecentRef[];
  /** The project's name from the SDK's context (≤ 128 characters, sanitized). Optional. */
  projectName?: string;
  /** The user's local weekday and time, e.g. "Friday 15:42" (sanitized). Optional. */
  clientTime?: string;
  /** People mentioned with @ in the latest message (at most 5). Untrusted: sanitized and
   * put in the conversation note; an assignment is still confirmed with find_person. Optional. */
  mentionedPeople?: PersonRef[];
  /** "Help me" on an issue in the Insights panel (shared/insights.ts). Untrusted: the engine sanitizes (drops
   * invalid data, never 400). Optional. */
  insightsHelp?: InsightsHelp;
  /** The work items selected on a backlog or in query results when the Boardmate sidebar opened (at most
   * MAX_SELECTED_ITEMS, same shape as recentRefs). Untrusted: the engine sanitizes like recentRefs and puts them in the
   * conversation note, never in system. Optional. */
  selectedItems?: RecentRef[];
}

export type SourceKind = "wiki" | "repo" | "msdocs";
export interface SourceRef {
  key: string;
  kind: SourceKind;
  title: string;
  url: string;
  /** The section heading (Microsoft's documentation) or the page's/file's path (wiki, repo); shown in the source card. */
  detail?: string;
}

/** The assistant's suggestion for a new iteration or area. */
export interface NodeProposal {
  kind: "iteration" | "area";
  parentPath: string;
  name: string;
  startDate?: string;
  finishDate?: string;
  addToTeam?: boolean;
}

/** Which documentation a project allows the assistant to search. */
export interface DocCapabilities {
  wiki: boolean;
  adoDocs: boolean;
  repoDocs: boolean;
}
export const DEFAULT_DOC_CAPABILITIES: DocCapabilities = { wiki: true, adoDocs: true, repoDocs: false };

/** Stable source key: "s" + 8 hex of FNV-1a (32 bits) over the URL. Pure
 * arithmetic, no Node crypto, since it also runs in the browser. */
export function sourceKey(url: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) {
    h ^= url.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `s${h.toString(16).padStart(8, "0")}`;
}

export type Outcome = "ok" | "error" | "aborted";

export const MAX_FIELD_CHARS = 20000;
/** Longest iteration/area path in a create suggestion. */
export const MAX_CREATE_PATH_LENGTH = 400;
/** Longest type name in a create suggestion. */
export const MAX_CREATE_TYPE_LENGTH = 128;
/** More create suggestions than this in a single turn are rejected. */
export const MAX_CREATE_PROPOSALS_PER_TURN = 5;

export function isValidCompleteRequest(x: unknown): x is CompleteRequest {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.projectId === "string" &&
    typeof o.workItemId === "number" &&
    typeof o.feature === "string" &&
    (FEATURES as readonly string[]).includes(o.feature) &&
    typeof o.fieldContent === "string" &&
    (o.adhocPrompt === undefined || typeof o.adhocPrompt === "string") &&
    (o.templateId === undefined || typeof o.templateId === "string") &&
    (o.target === undefined || typeof o.target === "string") &&
    (o.values === undefined || isStringRecord(o.values)) &&
    (o.targets === undefined || (Array.isArray(o.targets) && o.targets.every(isCompleteTarget))) &&
    (o.type === undefined || typeof o.type === "string") &&
    (o.runnable === undefined || (Array.isArray(o.runnable) && o.runnable.every((r) => typeof r === "string"))) &&
    (o.readItemValues === undefined || typeof o.readItemValues === "boolean") &&
    (o.inlineTemplate === undefined ||
      (typeof o.inlineTemplate === "object" && o.inlineTemplate !== null && !Array.isArray(o.inlineTemplate)))
  );
}

function isCompleteTarget(x: unknown): x is CompleteTarget {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return typeof o.ref === "string" && typeof o.name === "string";
}

function isStringRecord(x: unknown): x is Record<string, string> {
  return (
    typeof x === "object" &&
    x !== null &&
    !Array.isArray(x) &&
    Object.values(x).every((v) => typeof v === "string")
  );
}

function isValidChatTurn(x: unknown): x is ChatTurn {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    (o.role === "user" || o.role === "assistant") &&
    typeof o.content === "string" &&
    (o.interrupted === undefined || typeof o.interrupted === "boolean")
  );
}

/** Accepts unknown fields, and never rejects on recentRefs/projectName; they
 * are sanitized by the engine (conversation-note.ts). That way the extension can be deployed
 * before the engine and vice versa. */
export function isValidChatRequest(x: unknown): x is ChatRequest {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.projectId === "string" &&
    Array.isArray(o.messages) &&
    o.messages.every(isValidChatTurn) &&
    (o.clientFeatures === undefined ||
      (Array.isArray(o.clientFeatures) &&
        o.clientFeatures.length <= MAX_CLIENT_FEATURES &&
        o.clientFeatures.every((f) => typeof f === "string"))) &&
    (o.invalidatePaths === undefined || typeof o.invalidatePaths === "boolean")
  );
}

/** Known capabilities from a validated request; unknown strings are silently dropped. */
export function knownClientFeatures(req: ChatRequest): Set<ClientFeature> {
  return new Set((req.clientFeatures ?? []).filter((f): f is ClientFeature => (CLIENT_FEATURES as readonly string[]).includes(f)));
}

function isValidChildSuggestion(x: unknown): x is ChildSuggestion {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.title === "string" &&
    o.title.trim() !== "" &&
    typeof o.description === "string" &&
    o.description.trim() !== "" &&
    (o.steps === undefined || (Array.isArray(o.steps) && o.steps.length <= MAX_CHILD_STEPS && o.steps.every(isValidChildStep)))
  );
}

export function isValidGenerateChildrenRequest(x: unknown): x is GenerateChildrenRequest {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.projectId === "string" &&
    Number.isSafeInteger(o.parentId) && (o.parentId as number) > 0 &&
    typeof o.parentType === "string" &&
    typeof o.childType === "string" &&
    (o.focus === undefined || (typeof o.focus === "string" && o.focus.length <= MAX_FOCUS_LENGTH))
  );
}

export function isValidCreateChildrenRequest(x: unknown): x is CreateChildrenRequest {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.projectId === "string" &&
    Number.isSafeInteger(o.parentId) && (o.parentId as number) > 0 &&
    typeof o.parentType === "string" &&
    typeof o.childType === "string" &&
    Array.isArray(o.items) &&
    o.items.every(isValidChildSuggestion)
  );
}

/** POST /ai/test-steps: write or improve a Test Case's steps. */
export interface TestStepsRequest {
  projectId: string;
  workItemId: number;
}

export interface TestStepsResponse {
  /** The work item's revision the suggestion is based on; the client writes only if it is unchanged. */
  rev: number;
  title: string;
  mode: "write" | "improve";
  base: ParsedSteps;
  suggested: StepItem[];
  basis: {
    requirements: { id: number; title: string; criteria: number }[];
    siblings: number;
    shared: { id: number; title: string }[];
  };
}

export function isValidTestStepsRequest(x: unknown): x is TestStepsRequest {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.projectId === "string" &&
    o.projectId !== "" &&
    o.projectId.length <= 64 &&
    typeof o.workItemId === "number" &&
    Number.isSafeInteger(o.workItemId) &&
    o.workItemId > 0
  );
}

/** Status of a documentation source in the project settings. */
export type SourceStatus = "active" | "pending-approval" | "basic-search" | "unavailable";
export interface DocSourcesStatus {
  wiki: SourceStatus;
  repoDocs: SourceStatus;
  adoDocs: SourceStatus;
}

/** A wiki under "Found in the project" (GET /ai/doc-sources/found): only name and count, never content. */
export interface FoundWiki {
  name: string;
  kind: "project" | "code";
  /** The code wiki's mapped path, e.g. "/docs". */
  path?: string;
  /** Number of pages; null = could not be read. */
  pages: number | null;
  /** The count reached the cap (there are more). */
  capped?: boolean;
}

/** A repo under "Found in the project": the number of .md files. */
export interface FoundRepo {
  name: string;
  /** null = could not be read (or too large to list). */
  mdFiles: number | null;
  capped?: boolean;
}

/** The response from GET /ai/doc-sources/found; a list is null when it could not be read. */
export interface DocSourcesFound {
  wikis: FoundWiki[] | null;
  repos: FoundRepo[] | null;
  /** Repos beyond the cap that were not counted. */
  moreRepos?: number;
}
