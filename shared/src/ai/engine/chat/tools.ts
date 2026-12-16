import { ADO_API_VERSION, tokenizeImages } from "@boardmate/shared";
import { htmlToCompactText } from "@boardmate/shared/src/ai/html-lines";
import { checkCreateProposal, checkFieldProposal, FIELD_PROPOSAL_MODES, MAX_ALLOWED_STATES, MAX_MOVE_ITEMS, MAX_TITLE_LENGTH, PROPOSAL_FIELDS, proposalFieldKind, relationTargetId, type FieldProposalMode, type TypePair, type WorkItemRef } from "@boardmate/shared";
import { MAX_PLAN_ROWS } from "@boardmate/shared/src/plan";
import { MAX_LIST_ROWS, type CodeCard } from "@boardmate/shared";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { stripFenceMarkers } from "@boardmate/shared/src/ai/fence";
import { checkCustomFieldValue } from "@boardmate/shared/src/custom-fields";
import { prepareHtmlFieldText } from "@boardmate/shared/src/html-markdown";
import { AdoUnavailableError } from "../workitem/parent-context";
import { resolveExcludedStates, sanitizeFilters, type SearchFilters, type SearchHit } from "./search/search-types";
import { PROPOSE_PLAN_TOOL, proposePlan } from "./plan-tools";
import { ASK_USER_TOOL, askUser } from "./ask-user-tool";
import { buildWorkItemCard } from "./item-card";
import {
  adoFailure,
  notInProjectResult,
  outsideProject,
  parentIdOf,
  parseWorkItemId,
  summarize,
  SUMMARY_FIELDS,
  type AdoWorkItem,
  type ToolExecContext,
  type ToolResult,
} from "./tool-common";
import {
  iterationKeyword,
  nextAfterTarget,
  NO_SPRINT_MESSAGE,
  noSprintAfterMessage,
  resolveIterationKeyword,
  resolveNextAfter,
} from "./iteration-resolve";
import { isBacklogKeyword, resolveBacklogScope, resolveNoSprintPaths } from "./backlog-resolve";
import { getIterationSummary, listAreas, listIterations } from "./iteration-tools";
import { getWorkItemComments, runSavedQuery } from "./query-tools";
import { extractWorkItemRefs } from "./work-item-refs";
import { extractPathRefs } from "./path-refs";
import { logError } from "@boardmate/shared/src/ai/log-sink";
import { findCandidate, findPerson, findSeenPerson, loadPeople } from "./person-tools";
import { fetchTypeFieldNames } from "../workitem/description-field";
import { isUnusualHierarchy } from "../workitem/type-pairs";
import { existingIds, PROPOSAL_SHOWN, proposeLink, proposeMoveWorkItems, resolveProposalPath } from "./move-link-tools";
import { adoFetch, adoReadFetch } from "../ado-fetch";
import {
  getAdoDoc,
  getDoc,
  listDocSources,
  searchAdoDocs,
  searchDocs,
} from "./doc-tools";
import { ADO_DOCS_TOOL_NAMES, DOC_TOOL_NAMES } from "./tool-selection";
import { PROPOSE_CREATE_NODE_TOOL, proposeCreateNode } from "./node-tools";
import { CODE_TOOL_NAMES, CODE_TOOLS, executeCodeTool, newCardKey } from "./code-tools";
import { GET_WORK_ITEM_HISTORY_TOOL, getWorkItemHistory } from "./history-tools";
import { executeReachTool, REACH_PROPOSAL_TOOL_NAMES, REACH_TOOL_NAMES, REACH_TOOLS } from "./reach-tools";
import { executeInsightTool, INSIGHT_PROPOSAL_TOOL_NAMES, INSIGHT_TOOL_NAMES, INSIGHT_TOOLS } from "./insight-tools";

export const TOOL_RESULT_MAX_CHARS = 6000;
const TRUNCATION_SUFFIX = "…(truncated)";

/** Cuts a tool result so that it (including the suffix) never exceeds `max`. */
export function capResult(content: string, max = TOOL_RESULT_MAX_CHARS): string {
  if (content.length <= max) return content;
  if (max <= TRUNCATION_SUFFIX.length) return TRUNCATION_SUFFIX.slice(0, Math.max(0, max));
  return content.slice(0, max - TRUNCATION_SUFFIX.length) + TRUNCATION_SUFFIX;
}

/** The fields propose_field_update accepts (kind and modes in shared/field-proposals.ts). */
export const SUPPORTED_PROPOSAL_FIELDS: readonly string[] = PROPOSAL_FIELDS;

const RELATED_ITEMS_CAP = 10;
/** Relations that do not point to a work item (get_related_items skips them). */
const NON_WORK_ITEM_RELS = new Set(["ArtifactLink", "Hyperlink", "AttachedFile"]);
/** Cap per long HTML field (description, AC, repro steps) in get_work_item. */
export const LONG_FIELD_MAX_CHARS = 2000;
/** Shrink steps per long field when get_work_item would otherwise exceed TOOL_RESULT_MAX_CHARS. */
const LONG_FIELD_SHRINK_STEPS = [1200, 800, 400, 0];
const API_VERSION = ADO_API_VERSION;
/** get_work_item when a long field has images. */
const IMAGE_NOTE =
  "Images in the fields are shown as [image N]. On replace: keep each marker exactly, on its own line where the image should be.";

export const CHAT_TOOLS: ToolDefinition[] = [
  {
    name: "get_work_item",
    description:
      "Gets a work item in the current project: title, type, state, iteration (sprint), area, " +
      "priority, created/changed, parent (parentId), assigned to, tags, description, acceptance criteria and repro steps.",
    parameters: {
      type: "object",
      properties: { id: { type: "number" }, asOf: { type: "string", description: "YYYY-MM-DD: as it was then" } },
      required: ["id"],
    },
  },
  {
    name: "search_work_items",
    description:
      "Searches work items in the current project. All parameters are optional; none = the most recently changed. " +
      "Sorted by most recently changed; for most recently created or new work items use orderBy \"created\". " +
      "areaPath and iteration paths are full paths (list_areas / list_iterations). In states only give state values you " +
      "have seen in the project, never guessed. At most 20 hits; moreAvailable=true means there are more.",
    parameters: {
      type: "object",
      properties: {
        text: { type: "string", description: "Content words for title/description/acceptance criteria (not 'backlog', 'work items')" },
        types: { type: "array", items: { type: "string" }, description: "e.g. ['Bug']" },
        states: { type: "array", items: { type: "string" } },
        assignedToMe: { type: "boolean", description: "'my' work items" },
        assignedTo: { type: "string", description: "Someone else's name" },
        iteration: {
          type: "string",
          description:
            "'current' (this sprint), 'next', 'next after <path>', 'backlog' (the team's backlog, not in a sprint: unfinished " +
            "requirement-level items and their tasks; types is ignored) or a full path",
        },
        areaPath: { type: "string", description: "e.g. Project\\Area" },
        changedWithinDays: { type: "number", description: "'last week' 7, 'last month' 30" },
        notChangedWithinDays: { type: "number", description: "'not touched in 60 days' 60; not with changedWithinDays" },
        missing: {
          type: "array",
          items: { type: "string", enum: ["parent", "assignedTo", "iteration"] },
          description: "'parent' = no parent (give types; top-level types never have one), 'assignedTo' = unassigned, 'iteration' = no sprint",
        },
        orderBy: { type: "string", enum: ["changed", "created"] },
        recentlyMine: { type: "string", enum: ["changed", "viewed"], description: "'my recent' work items" },
        top: { type: "number" },
        excludeStateCategories: {
          type: "array",
          items: { type: "string", enum: ["Proposed", "InProgress", "Resolved", "Completed", "Removed"] },
          description: "'Not done'/'unfinished' = [\"Completed\", \"Removed\"]",
        },
      },
    },
  },
  {
    name: "get_related_items",
    description:
      "Gets a work item's linked work items. rel: System.LinkTypes.Hierarchy-Reverse = parent, Hierarchy-Forward = child, " +
      "Related = related.",
    parameters: {
      type: "object",
      properties: { id: { type: "number" } },
      required: ["id"],
    },
  },
  {
    name: "propose_field_update",
    description:
      "Drafts a new field value for one work item. Writes NOTHING: the user applies it. Description, acceptance criteria " +
      "and repro steps take simple markdown (paragraphs, bullet lists with -, numbered lists, **bold**, *italic*; no HTML). " +
      "mode \"append\" (all additions): only the new text, added at the end; the current content is kept. " +
      "mode \"replace\" (default; simple markdown, no HTML) replaces the whole field: only for a complete rewrite, never " +
      "for a field in truncatedFields. replace removes tables, links and other formatting: for small changes (a typo) prefer " +
      "append, or tell the user. Keep image markers ([image 1], [image 2] …) exactly, each on its own line; never invent one. " +
      `System.Title: replace (the whole title) or append (only the added text, after a space); plain text, at most ${MAX_TITLE_LENGTH} characters. ` +
      "System.Tags: \"add\"/\"remove\" ONE tag. System.State: replace with the state's name. Microsoft.VSTS.Common.Priority: 1–4. " +
      "System.AssignedTo: the uniqueName from find_person (call it first, never invent a person) or \"\" to unassign. " +
      "Iteration/area: an existing full path (list_iterations / list_areas; iteration also 'current'/'next'); several work " +
      "items or one with children: propose_move_work_items. " +
      "Other fields are not supported.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "number" },
        field: { type: "string", enum: [...PROPOSAL_FIELDS] },
        newValue: {
          type: "string",
          description:
            "append: only the text to add; replace: the whole new value. Rich fields: simple markdown, no HTML. Title: plain text. " +
            "Tags: the tag. AssignedTo: uniqueName or \"\". Iteration/area: full path",
        },
        mode: { type: "string", enum: ["replace", "append", "add", "remove"], description: "'add'/'remove' only for System.Tags" },
      },
      required: ["id", "field", "newValue"],
    },
  },
  {
    name: "propose_move_work_items",
    description:
      "Drafts moving SEVERAL work items to one iteration (sprint) or area, e.g. a work item with its children or its related " +
      "items. Writes NOTHING: the user approves in a card. rootId with includeChildren (one level) and/or includeRelated, " +
      `and/or ids; at most ${MAX_MOVE_ITEMS}. value: an existing full path (list_iterations / list_areas; iteration also ` +
      "'current'/'next') — never invent a path or an id. One work item without children: propose_field_update.",
    parameters: {
      type: "object",
      properties: {
        rootId: { type: "integer" },
        includeChildren: { type: "boolean" },
        includeRelated: { type: "boolean" },
        ids: { type: "array", items: { type: "integer" } },
        field: { type: "string", enum: ["System.IterationPath", "System.AreaPath"] },
        value: { type: "string", description: "e.g. Project\\Sprint 6" },
      },
      required: ["field", "value"],
    },
  },
  {
    name: "propose_link",
    description:
      "Drafts adding or removing a link between two work items. Writes NOTHING: the user approves. type = what targetId " +
      "becomes for sourceId; \"Link #7 as a child of #2\" = { sourceId: 2, targetId: 7, type: \"child\" }. A work item has " +
      "at most one parent. Only use ids that exist.",
    parameters: {
      type: "object",
      properties: {
        sourceId: { type: "integer" },
        targetId: { type: "integer" },
        type: { type: "string", enum: ["child", "parent", "related"] },
        action: { type: "string", enum: ["add", "remove"], description: "default 'add'" },
      },
      required: ["sourceId", "targetId", "type"],
    },
  },
  {
    name: "find_person",
    description:
      "Finds a person in Azure DevOps by name or username (people with work items in the project first; anyone found can be assigned): at most 10 " +
      "{ displayName, uniqueName }, exact=true when exactly one matches exactly. Call it before assigning (propose_field_update " +
      "with System.AssignedTo and the uniqueName). Several plausible and exact=false: ask, e.g. \"Do you mean Anna Smith or " +
      "Anna Berg?\". 'me', 'I', 'myself' = the user: query 'me'. No hit: say so; never invent a person.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
  {
    name: "propose_create_work_item",
    description:
      "Drafts a NEW work item. Creates NOTHING: the user reviews, can edit and must approve the card. 'under #X': give " +
      "parentId and the parent's iteration and area (get_work_item). Do not ask the user for optional fields — suggest " +
      "with what you have. Acceptance criteria only for types that have the field (e.g. User Story), never Task. " +
      "Iteration: an existing path, or 'current'/'next'.",
    parameters: {
      type: "object",
      properties: {
        type: { type: "string", description: "A type in the project, e.g. 'Task' or 'Bug'" },
        title: { type: "string", description: `At most ${MAX_TITLE_LENGTH} characters` },
        description: { type: "string", description: "Simple markdown, no HTML" },
        acceptanceCriteria: { type: "string", description: "Simple markdown, e.g. a bullet list" },
        parentId: { type: "integer" },
        iterationPath: { type: "string", description: "Full path, e.g. Project\\Sprint 5, or 'current'/'next'" },
        areaPath: { type: "string", description: "Full path, e.g. Project\\Area" },
      },
      required: ["type", "title"],
    },
  },
  {
    name: "list_iterations",
    description: "Lists the project's iterations (sprints) with dates and which one is in progress.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "get_iteration_summary",
    description: "Summarizes a sprint: work items per type and state.",
    parameters: {
      type: "object",
      properties: { iteration: { type: "string", description: "'current' or an iteration path" } },
      required: ["iteration"],
    },
  },
  {
    name: "list_areas",
    description: "Lists the project's area paths (areas/teams).",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "run_saved_query",
    description: "Runs a saved query by name (or part of it), e.g. 'run the query My bugs'.",
    parameters: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
    },
  },
  {
    name: "get_work_item_comments",
    description: "Gets the latest comments on a work item: what has been discussed or written.",
    parameters: {
      type: "object",
      properties: { id: { type: "integer" } },
      required: ["id"],
    },
  },
  GET_WORK_ITEM_HISTORY_TOOL,
  {
    name: "search_docs",
    description:
      "Searches the project's own documentation (the wiki and, if turned on, markdown in the repos). Use first for questions " +
      "about the project itself — goals, schedule, technology, decisions, product information, team, ways of working — or " +
      "anything that may be documented. Hits: ref, title, path, excerpt, source_key; read one in full with get_doc. No hits: " +
      "try once more with synonyms.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords (nouns, names, years), not the sentence, e.g. \"schedule done 2027\"" },
        top: { type: "integer" },
      },
      required: ["query"],
    },
  },
  {
    name: "list_doc_sources",
    description: "Lists the project's documentation sources (wikis with page counts, repos with .md counts, and which are turned off).",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "get_doc",
    description:
      "Reads a wiki page or .md file by its ref, exactly as search_docs returned it — never invent or change a ref. " +
      "For a wiki link the user pasted (…/_wiki/wikis/…), give url instead.",
    parameters: {
      type: "object",
      properties: { ref: { type: "string" }, url: { type: "string" } },
    },
  },
  {
    name: "search_ado_docs",
    description:
      "Searches Microsoft's Azure DevOps Services documentation. Query in English with ADO's terms (e.g. 'create iteration'). " +
      "The two best hits have the section's text, the others an excerpt; read more with get_ado_doc.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" }, top: { type: "integer" } },
      required: ["query"],
    },
  },
  {
    name: "get_ado_doc",
    description:
      "Reads a section of Microsoft's Azure DevOps documentation in full, with the page's other headings: when an excerpt " +
      "is not enough or the user refers to an earlier source. Give source_key exactly as returned (or from [source:<source_key>] " +
      "in an earlier answer), or the page's title or heading.",
    parameters: {
      type: "object",
      properties: { source_key: { type: "string" }, title: { type: "string" } },
    },
  },
  // Offered only to clients with "create-node" (tool-selection.ts).
  PROPOSE_CREATE_NODE_TOOL,
  // Offered only to clients with "custom-fields" (tool-selection.ts).
  {
    name: "list_fields",
    description:
      "Lists the fields a change can be suggested for on a work item: ref, name, kind and, for pick lists, the allowed " +
      "values. Use before propose_field_update on a non-standard field; use ref exactly as here.",
    parameters: {
      type: "object",
      properties: { id: { type: "number" } },
      required: ["id"],
    },
  },
  PROPOSE_PLAN_TOOL,
  // Offered only to clients with "code" when the project has turned on code (tool-selection.ts).
  ...CODE_TOOLS,
  // Comments, artifact links, sprint capacity, test plans and pipelines (reach-tools.ts; gating in tool-selection.ts).
  ...REACH_TOOLS,
  // Analytics, wiki pages, PR threads, commit search and text attachments (insight-tools.ts; gating in tool-selection.ts).
  ...INSIGHT_TOOLS,
  // Structured questions to the user (ask-user-tool.ts): only to clients with "ask-user" (tool-selection.ts).
  ASK_USER_TOOL,
];


function stringField(fields: Record<string, unknown>, name: string): string {
  const v = fields[name];
  return typeof v === "string" ? v : "";
}

/** Richer summary for a single looked-up work item — unlike
 * `summarize()` (used for search/related lists, kept light for
 * the token budget) this includes field content actually needed to
 * answer questions about the work item. Missing fields become empty string/null, no crash.
 *
 * Short fields (iteration, area, priority, dates, parent) come BEFORE the
 * long text fields: the result is cut at TOOL_RESULT_MAX_CHARS, and a long
 * description must not push out e.g. the iteration. */
function summarizeDetailed(item: AdoWorkItem, longFieldMax = LONG_FIELD_MAX_CHARS, flagAll = false): Record<string, unknown> {
  const fields = item.fields ?? {};
  const assignedTo = fields["System.AssignedTo"];
  const assignedToName =
    typeof assignedTo === "string"
      ? assignedTo
      : typeof assignedTo === "object" && assignedTo !== null
        ? ((assignedTo as { displayName?: string }).displayName ?? null)
        : null;
  const priority = fields["Microsoft.VSTS.Common.Priority"];
  // Long HTML fields are cut one by one (the JSON stays valid) and flagged in
  // truncatedFields — early in the object, so the model knows it has only seen
  // the beginning and never suggests "replace" to keep old text.
  // flagAll: the result is shrunk to fit in TOOL_RESULT_MAX_CHARS — then
  // every non-empty long field is flagged, even one that happens to fit entirely.
  const truncatedFields: string[] = [];
  let images = false;
  const longField = (name: string): unknown => {
    const raw = fields[name];
    if (typeof raw !== "string") return raw ?? "";
    // Images become markers before cutting: no address (or data URI) reaches the model. Then compact text instead
    // of ADO's HTML (styles, divs, spans): the same content for roughly half the tokens.
    const tokenized = tokenizeImages(raw);
    if (tokenized !== raw) images = true;
    const v = htmlToCompactText(tokenized);
    if (v.length <= longFieldMax && !(flagAll && v !== "")) return v;
    truncatedFields.push(name);
    return capResult(v, longFieldMax);
  };
  const description = longField("System.Description");
  const acceptanceCriteria = longField("Microsoft.VSTS.Common.AcceptanceCriteria");
  const reproSteps = longField("Microsoft.VSTS.TCM.ReproSteps");
  return {
    ...summarize(item),
    truncatedFields,
    ...(images ? { images: IMAGE_NOTE } : {}),
    iterationPath: stringField(fields, "System.IterationPath"),
    areaPath: stringField(fields, "System.AreaPath"),
    priority: typeof priority === "number" && Number.isFinite(priority) ? priority : null,
    createdDate: stringField(fields, "System.CreatedDate"),
    changedDate: stringField(fields, "System.ChangedDate"),
    parentId: parentIdOf(item),
    assignedTo: assignedToName,
    tags: fields["System.Tags"] ?? "",
    description,
    acceptanceCriteria,
    reproSteps,
  };
}

async function getWorkItem(id: number, ctx: ToolExecContext): Promise<ToolResult> {
  const res = await adoReadFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitems/${id}?$expand=relations&api-version=${API_VERSION}`,
    { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal },
  );
  if (!res.ok) return adoFailure(res.status, "work item not found in the project");
  const item = (await res.json()) as AdoWorkItem;
  // GET workitems/{id} answers for the whole organization: another project's item is refused (owner decision 2026-10-27).
  if (outsideProject(item.fields?.["System.TeamProject"], ctx)) return notInProjectResult(id);
  let content = JSON.stringify(summarizeDetailed(item));
  // The global cap in executeTool would otherwise cut in the middle of the JSON (invalid,
  // and a cut field without a flag in truncatedFields). Shrink the long fields
  // step by step until the result fits.
  for (const max of LONG_FIELD_SHRINK_STEPS) {
    if (content.length <= TOOL_RESULT_MAX_CHARS) break;
    content = JSON.stringify(summarizeDetailed(item, max, true));
  }
  // The work item card (chunk "item") is never model context; chat.ts only sends it to clients with "item-card".
  return { ok: true, content, ...(ctx.itemCards ? { card: await buildWorkItemCard(item, ctx) } : {}) };
}

/** "YYYY-MM-DD" (end of that day, UTC) or an ISO UTC time; a real date, not in the future. */
function parseAsOf(raw: unknown): { iso: string; label: string } | string {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z)?$/.test(raw)) return "asOf must be a date YYYY-MM-DD";
  const day = raw.slice(0, 10);
  if (Number.isNaN(Date.parse(`${day}T00:00:00Z`)) || new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) return "asOf must be a real date";
  const iso = raw.length === 10 ? `${day}T23:59:59Z` : raw;
  if (raw.length === 10 ? day > new Date().toISOString().slice(0, 10) : Date.parse(iso) > Date.now()) return "asOf cannot be in the future";
  return { iso, label: raw };
}

/** A work item as it was at a time (ADO's asOf read). The item must be in the project now (project-scoped WIQL) and
 * then; the result is wrapped, so the historical title and state never become a chip or a card. */
async function getWorkItemAsOf(id: number, raw: unknown, ctx: ToolExecContext): Promise<ToolResult> {
  const asOf = parseAsOf(raw);
  if (typeof asOf === "string") return { ok: false, content: asOf };
  const found = await existingIds([id], ctx);
  if (!(found instanceof Set)) return found;
  if (!found.has(id)) return notInProjectResult(id);
  const res = await adoReadFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitems/${id}?asOf=${encodeURIComponent(asOf.iso)}&$expand=relations&api-version=${API_VERSION}`,
    { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal },
  );
  if (res.status === 400 || res.status === 404) return { ok: false, content: `#${id} did not exist yet on ${asOf.label} (or can't be read as of then)` };
  if (!res.ok) return adoFailure(res.status, "work item not found in the project");
  const item = (await res.json()) as AdoWorkItem;
  if (outsideProject(item.fields?.["System.TeamProject"], ctx)) return notInProjectResult(id);
  const created = Date.parse(String(item.fields?.["System.CreatedDate"] ?? ""));
  if (!Number.isNaN(created) && created > Date.parse(asOf.iso)) return { ok: false, content: `#${id} did not exist yet on ${asOf.label}` };
  const wrap = (max?: number) =>
    JSON.stringify({ asOf: asOf.label, note: `as of ${asOf.label} — values may have changed since`, item: summarizeDetailed(item, max, max !== undefined) });
  let content = wrap();
  for (const max of LONG_FIELD_SHRINK_STEPS) {
    if (content.length <= TOOL_RESULT_MAX_CHARS) break;
    content = wrap(max);
  }
  return { ok: true, content };
}

const SIMPLER_SEARCH =
  "The search was simpler than usual (word matching in title/description/acceptance criteria, without relevance ranking)";
/** The note is only given when free text should have gone to Search but could not —
 * not when WIQL was chosen because filters required it ("filters"). */
const WIQL_NOTES = {
  unavailable: `${SIMPLER_SEARCH} because the advanced search service is not available in this environment — feel free to mention it to the user.`,
  error: `${SIMPLER_SEARCH} because the advanced search service did not respond as expected right now (temporary error) — feel free to mention it to the user.`,
} as const;

/** Note when the search service only found something in its broader attempt. */
const BROADENED_NOTE = "no exact hits — showing a broader search.";

/** How many valid types the model gets to see when a type is unknown. */
const MAX_VALID_TYPES_SHOWN = 10;

/**
 * Validates `types` against the project's types: case-insensitive matching, normalized
 * to ADO's spelling. Unknown types are removed (`note` says which); if all are unknown →
 * `ok:false`. Type list unavailable (missing, empty, error) → the types are passed unchanged.
 */
async function validateSearchTypes(
  types: string[],
  ctx: ToolExecContext,
): Promise<{ types: string[]; note?: string } | ToolResult> {
  let known: string[] = [];
  try {
    known = (await ctx.listWorkItemTypes?.()) ?? [];
  } catch {
    known = [];
  }
  if (known.length === 0) return { types };
  const byLower = new Map(known.map((t) => [t.toLowerCase(), t]));
  const valid: string[] = [];
  const unknown: string[] = [];
  for (const t of types) {
    const match = byLower.get(t.toLowerCase());
    if (match === undefined) unknown.push(t);
    else if (!valid.includes(match)) valid.push(match);
  }
  if (unknown.length === 0) return { types: valid };
  const validList = `Valid types in the project: ${known.slice(0, MAX_VALID_TYPES_SHOWN).join(", ")}`;
  if (valid.length === 0) {
    return { ok: false, content: `unknown types: ${unknown.join(", ")}. ${validList}.` };
  }
  return { types: valid, note: `unknown types were removed: ${unknown.join(", ")}. ${validList}.` };
}

/** Filters that contradict each other: a message to the model instead of a silently empty or too broad search. */
function filterConflict(f: SearchFilters): string | null {
  if (f.changedWithinDays !== undefined && f.notChangedWithinDays !== undefined) {
    return "give either changedWithinDays (changed recently) or notChangedWithinDays (not touched in a long time), not both";
  }
  if (f.missing?.includes("assignedTo") && (f.assignedToMe || f.assignedTo !== undefined)) {
    return "missing assignedTo (no assignee) contradicts assignedTo/assignedToMe — remove one of them";
  }
  if (f.missing?.includes("iteration") && f.iteration !== undefined) {
    return "missing iteration (no sprint) contradicts iteration — remove one of them";
  }
  // The backlog's children (task level) are fetched with a separate query without these filters: reject rather than
  // let a bulk change hit children the filter would have excluded.
  if (f.iteration !== undefined && isBacklogKeyword(f.iteration) && (f.notChangedWithinDays !== undefined || f.missing)) {
    return "iteration \"backlog\" cannot be combined with notChangedWithinDays or missing — use missing [\"iteration\"] with types instead";
  }
  return null;
}

/** The search filters that search_work_items and bulk selection for plans share: sanitized,
 * types checked, excluded categories and 'current'/'next' resolved. */
async function prepareSearchFilters(
  args: Record<string, unknown>,
  ctx: ToolExecContext,
): Promise<{ filters: SearchFilters; typesNote?: string } | ToolResult> {
  const filters = sanitizeFilters(args);
  const conflict = filterConflict(filters);
  if (conflict) return { ok: false, content: conflict };
  // The field mapping's text fields (e.g. a custom acceptance field) are searched too — only with free text.
  if (filters.text && ctx.listTextFields) {
    try {
      const extra = await ctx.listTextFields();
      if (extra.length > 0) filters.extraTextFields = extra;
    } catch {
      // An error gives the default fields; the search continues.
    }
  }
  // "backlog": the team's backlog (chat/backlog-resolve.ts). The types come from ADO's backlog levels and replace
  // the model's; not done (Completed/Removed) always applies, and the task-level children come along.
  const backlog = filters.iteration !== undefined && isBacklogKeyword(filters.iteration);
  if (backlog) {
    const scope = await resolveBacklogScope(ctx);
    if ("ok" in scope) return scope;
    filters.iteration = scope.iterationPath;
    filters.iterationExact = true;
    filters.types = scope.parentTypes;
    if (scope.childTypes.length > 0) filters.childTypes = scope.childTypes;
    filters.excludeStateCategories = [...new Set([...(filters.excludeStateCategories ?? []), "Completed" as const, "Removed" as const])];
  }
  let typesNote: string | undefined;
  if (filters.types?.length && !backlog) {
    const checked = await validateSearchTypes(filters.types, ctx);
    if ("ok" in checked) return checked;
    filters.types = checked.types;
    typesNote = checked.note;
  }
  if (filters.excludeStateCategories) {
    // The categories come from the project's types; without them we never guess state names.
    let categories: Awaited<ReturnType<NonNullable<ToolExecContext["listStateCategories"]>>> = null;
    try {
      categories = (await ctx.listStateCategories?.()) ?? null;
    } catch {
      categories = null;
    }
    // Also refuse when a requested type has no categories: otherwise "not done" would
    // silently become all states for that type.
    const known = new Set([...(categories?.keys() ?? [])].map((k) => k.toLowerCase()));
    // The backlog's children (task level) are filtered on the same states: their types count too.
    const stateTypes = filters.childTypes ? [...(filters.types ?? []), ...filters.childTypes] : filters.types;
    const missingType = stateTypes?.some((t) => !known.has(t.toLowerCase()));
    if (!categories || categories.size === 0 || missingType) {
      return {
        ok: false,
        content: "the state categories could not be read right now — give the states (states) instead, or try again",
      };
    }
    filters.excludeStates = resolveExcludedStates(stateTypes, categories, filters.excludeStateCategories);
  }
  if (filters.missing?.includes("iteration")) {
    // "No sprint": exactly the team's backlog iteration or the project root (chat/backlog-resolve.ts).
    const paths = await resolveNoSprintPaths(ctx);
    if (!Array.isArray(paths)) return paths;
    filters.noSprintPaths = paths;
  }
  const after = filters.iteration && !backlog ? nextAfterTarget(filters.iteration) : null;
  const keyword = filters.iteration && !backlog && !after ? iterationKeyword(filters.iteration) : null;
  if (after) {
    const resolved = await resolveNextAfter(after, ctx);
    if (resolved === null) return { ok: false, content: noSprintAfterMessage(after) };
    if (typeof resolved !== "string") return resolved;
    filters.iteration = resolved;
  } else if (keyword) {
    // Resolve "current"/"next" to a path before WIQL is built (never @CurrentIteration).
    const resolved = await resolveIterationKeyword(keyword, ctx);
    if (resolved === null) return { ok: false, content: NO_SPRINT_MESSAGE[keyword] };
    if (typeof resolved !== "string") return resolved;
    filters.iteration = resolved;
  }
  return { filters, ...(typesNote ? { typesNote } : {}) };
}

const searchCtx = (ctx: ToolExecContext) => ({
  token: ctx.token,
  projectId: ctx.projectId,
  org: ctx.org,
  adoBaseUrl: ctx.adoBaseUrl,
  searchBaseUrl: ctx.searchBaseUrl,
  fetchFn: ctx.fetchFn,
  signal: ctx.signal,
});

/** Bulk selection for a plan: the same filters as search_work_items, at most MAX_PLAN_ROWS hits. */
async function searchForPlan(
  query: Record<string, unknown>,
  ctx: ToolExecContext,
): Promise<{ hits: SearchHit[]; truncated: boolean; backlog?: string } | ToolResult> {
  const prepared = await prepareSearchFilters(query, ctx);
  if ("ok" in prepared) return prepared;
  const filters: SearchFilters = { ...prepared.filters, top: MAX_PLAN_ROWS, forceWiql: true };
  try {
    const outcome = await ctx.workItemSearch.search(filters, searchCtx(ctx));
    // A broader search (no exact hits) must never become rows in a bulk change.
    if (outcome.broadened) return { hits: [], truncated: false };
    const hits = outcome.hits.slice(0, MAX_PLAN_ROWS);
    // The backlog (iterationExact): the card shows the origin as "Backlog · <path>".
    const backlog = filters.iterationExact && filters.iteration ? { backlog: filters.iteration } : {};
    return { hits, truncated: outcome.moreAvailable === true, ...backlog };
  } catch (e) {
    if (e instanceof AdoUnavailableError) return adoFailure(e.status, "the search failed");
    throw e;
  }
}

/**
 * Search hits as the model sees them: no empty snippet or missing assignee, and a sprint shared by every hit given
 * once (a sprint query repeats the same full path 20 times). The cards and the eval use the full hits.
 */
export function compactHits(hits: readonly SearchHit[]): { iteration?: string; items: Record<string, unknown>[] } {
  const shared = hits.length > 1 && hits.every((h) => h.iteration === hits[0]!.iteration) ? hits[0]!.iteration : undefined;
  const items = hits.map((h) => {
    const o: Record<string, unknown> = { id: h.id, title: h.title, type: h.type, state: h.state };
    if (h.assignedTo) o.assignedTo = h.assignedTo;
    if (shared === undefined && h.iteration) o.iteration = h.iteration;
    if (h.snippet) o.snippet = h.snippet;
    if (h.parent !== undefined) o.parent = h.parent;
    return o;
  });
  return shared ? { iteration: shared, items } : { items };
}

/** The predefined query "My activity" (Work API; documented only as 7.2-preview.1, Services only like the product — any failure falls back to "changed"). */
const MY_ACTIVITY_API_VERSION = "7.2-preview.1";
const MY_ACTIVITY_READ = 50;
const VIEWED_FILTERED_NOTE = "recently viewed can't be combined with filters, so these are the ones you changed most recently that match the filters";

/** Any filter besides recentlyMine, orderBy and top. */
function hasSearchFilters(f: SearchFilters): boolean {
  return Boolean(
    f.text || f.types?.length || f.states?.length || f.assignedToMe || f.assignedTo || f.iteration || f.areaPath ||
      f.changedWithinDays || f.notChangedWithinDays || f.missing?.length || f.excludeStateCategories?.length,
  );
}

const VIEWED_FALLBACK_NOTE = "your recently viewed items couldn't be read, so these are the ones you changed most recently";

/** recentlyMine "viewed": ADO's My activity (viewed or changed by the user), only the project's items, in ADO's order.
 * null when it can't be read (the caller falls back to "changed"). */
async function recentlyViewed(top: number, ctx: ToolExecContext): Promise<ToolResult | null> {
  let res: Response;
  try {
    res = await adoReadFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/work/predefinedqueries/myactivity?$top=${MY_ACTIVITY_READ}&includeCompleted=true&api-version=${MY_ACTIVITY_API_VERSION}`,
      { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal },
    );
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const results = ((await res.json().catch(() => null)) as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return null;
  const ids = [...new Set(results.map((r) => parseWorkItemId((r as { id?: unknown } | null)?.id)).filter((id): id is number => id !== null))].slice(0, MY_ACTIVITY_READ);
  if (ids.length === 0) return { ok: true, content: JSON.stringify({ engine: "myactivity", count: 0, items: [] }) };
  const found = await existingIds(ids, ctx);
  if (!(found instanceof Set)) return found;
  const kept = ids.filter((id) => found.has(id));
  const shown = kept.slice(0, top);
  if (shown.length === 0) return { ok: true, content: JSON.stringify({ engine: "myactivity", count: 0, items: [] }) };
  const batch = await adoReadFetch(ctx.fetchFn, `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitemsbatch?api-version=${API_VERSION}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ids: shown, fields: [...SUMMARY_FIELDS, "System.AssignedTo"] }),
    signal: ctx.signal,
  });
  if (!batch.ok) return adoFailure(batch.status, "the work items were not found in the project");
  const value = ((await batch.json().catch(() => null)) as { value?: unknown } | null)?.value;
  const byId = new Map((Array.isArray(value) ? (value as AdoWorkItem[]) : []).map((w) => [w.id, w]));
  const items = shown.flatMap((id) => {
    const w = byId.get(id);
    if (!w) return [];
    const who = w.fields?.["System.AssignedTo"] as { displayName?: unknown } | string | undefined;
    const assignedTo = typeof who === "string" ? who : typeof who?.displayName === "string" ? who.displayName : null;
    return [{ ...summarize(w), ...(assignedTo ? { assignedTo } : {}) }];
  });
  return {
    ok: true,
    content: JSON.stringify({ engine: "myactivity", count: items.length, items, ...(kept.length > shown.length ? { moreAvailable: true } : {}), note: "your recently viewed or changed work items in this project" }),
  };
}

async function searchWorkItems(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  let viewedNote: string | undefined;
  if (args.recentlyMine === "viewed") {
    // My activity can't be filtered: with any other filter, the filtered "changed" search answers instead (never
    // unfiltered results presented as filtered).
    if (hasSearchFilters(sanitizeFilters(args))) viewedNote = VIEWED_FILTERED_NOTE;
    else {
      const viewed = await recentlyViewed(sanitizeFilters(args).top, ctx);
      if (viewed) return viewed;
      viewedNote = VIEWED_FALLBACK_NOTE;
    }
  }
  const prepared = await prepareSearchFilters(args, ctx);
  if ("ok" in prepared) return prepared;
  const { filters, typesNote } = prepared;
  try {
    const outcome = await ctx.workItemSearch.search(filters, searchCtx(ctx));
    const payload: Record<string, unknown> = { engine: outcome.engine, count: outcome.hits.length, ...compactHits(outcome.hits) };
    if (outcome.moreAvailable) payload.moreAvailable = true;
    if (typesNote) payload.typesNote = typesNote;
    const notes: string[] = [];
    if (outcome.broadened) {
      payload.broadened = true;
      notes.push(BROADENED_NOTE);
    }
    if (outcome.engine === "wiql" && outcome.reason !== "filters" && filters.text) {
      notes.push(WIQL_NOTES[outcome.reason]);
    }
    if (viewedNote) notes.push(viewedNote);
    if (notes.length > 0) payload.note = notes.join(" ");
    return { ok: true, content: JSON.stringify(payload) };
  } catch (e) {
    if (e instanceof AdoUnavailableError) return adoFailure(e.status, "the search failed");
    throw e;
  }
}

async function getRelatedItems(id: number, ctx: ToolExecContext): Promise<ToolResult> {
  const res = await adoReadFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitems/${id}?$expand=relations&api-version=${API_VERSION}`,
    { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal },
  );
  if (!res.ok) return adoFailure(res.status, "work item not found in the project");
  const item = (await res.json()) as AdoWorkItem;
  // Another project's item and related items in other projects are never shown (owner decision 2026-10-27).
  if (outsideProject(item.fields?.["System.TeamProject"], ctx)) return notInProjectResult(id);
  // Only relations to work items: ArtifactLink (commits, builds), Hyperlink (arbitrary
  // address, may end in /workItems/N) and attachments are not work items. The first relation
  // per work item gives the type, so the model sees parent/child/related.
  const relOf = new Map<number, string>();
  for (const r of item.relations ?? []) {
    if (NON_WORK_ITEM_RELS.has(r.rel)) continue;
    const target = relationTargetId(r.url);
    if (target !== null && !relOf.has(target)) relOf.set(target, r.rel);
  }
  const relatedIds = [...relOf.keys()].slice(0, RELATED_ITEMS_CAP);
  if (relatedIds.length === 0) return { ok: true, content: JSON.stringify({ items: [] }) };

  const batchRes = await adoReadFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitemsbatch?api-version=${API_VERSION}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" },
      // Omit: a work item the user may not read (or that was deleted) is dropped instead of failing the whole call.
      body: JSON.stringify({
        ids: relatedIds,
        fields: [...SUMMARY_FIELDS, "System.TeamProject"],
        errorPolicy: "Omit",
      }),
      signal: ctx.signal,
    },
  );
  if (!batchRes.ok) return adoFailure(batchRes.status, "could not get related items");
  const value = ((await batchRes.json()) as { value?: unknown } | null)?.value;
  const items = (Array.isArray(value) ? (value as (AdoWorkItem | null)[]) : [])
    .filter((v): v is AdoWorkItem => typeof v === "object" && v !== null && typeof v.id === "number")
    .filter((v) => !outsideProject(v.fields?.["System.TeamProject"], ctx))
    .map((v) => ({ ...summarize(v), rel: relOf.get(v.id) ?? "" }));
  return { ok: true, content: JSON.stringify({ items }) };
}

/**
 * Does the work item exist in THIS project? Runs before a suggestion is sent, so that an
 * invented id never becomes a card that cannot be applied. A project-scoped
 * WIQL with the user's token: GET workitems/{id} is not filtered on the project in
 * the URL, but `@project` is. The id is an integer (parseWorkItemId) and
 * no user text ends up in the query. Fail closed: no hits (does not exist,
 * or is in another project), 401/403 and all errors (5xx, network, timeout,
 * unexpected response) stop the suggestion — an error says ADO is not responding, never that
 * the work item is missing. null = go ahead.
 */
async function checkWorkItemExists(id: number, ctx: ToolExecContext): Promise<ToolResult | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, content: "invalid work item id" };
  let status: number;
  let body: unknown;
  try {
    const res = await adoFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/wiql?api-version=${API_VERSION}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          query: `SELECT [System.Id] FROM WorkItems WHERE [System.Id] = ${id} AND [System.TeamProject] = @project`,
        }),
      },
    );
    status = res.status;
    body = res.ok ? await res.json() : null;
  } catch (e) {
    logError("chat.tools: existence check", e);
    return adoFailure(503, `work item #${id} does not exist in the project`);
  }
  if (status === 401 || status === 403) return { ok: false, content: `no permission for work item #${id}` };
  if (status < 200 || status >= 300) return adoFailure(status, `work item #${id} does not exist in the project`);
  const items = (body as { workItems?: unknown } | null)?.workItems;
  if (!Array.isArray(items)) return { ok: false, content: `unexpected response from Azure DevOps — could not check work item #${id}` };
  if (items.length === 0) return { ok: false, content: `work item #${id} does not exist in the project` };
  return null;
}

/**
 * The target's ref (title/type/state) for the card's chip — ONE batch read in the project,
 * only when the existence check has already accepted the id and the ref has not been sent in
 * the message. Purely cosmetic: all errors → null (the card only shows `#id`), not logged.
 */
async function readWorkItemRef(id: number, ctx: ToolExecContext): Promise<WorkItemRef | null> {
  try {
    const res = await adoFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitemsbatch?api-version=${API_VERSION}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [id], fields: SUMMARY_FIELDS, errorPolicy: "omit" }),
      },
    );
    if (!res.ok) return null;
    const value = ((await res.json()) as { value?: unknown } | null)?.value;
    const item = Array.isArray(value) ? (value as (AdoWorkItem | null)[]).find((v) => v?.id === id) : undefined;
    const f = item?.fields ?? {};
    const [title, type, state] = [f["System.Title"], f["System.WorkItemType"], f["System.State"]];
    if (typeof title !== "string" || typeof type !== "string" || typeof state !== "string") return null;
    return { id, title, type, state };
  } catch {
    return null;
  }
}

/**
 * A field's current value (HTML) for the duplicate check on append — ONE batch read in the project with the user's
 * token, after the existence check. An empty field is missing from the response and becomes "". All errors → undefined (no check).
 */
async function readFieldHtml(id: number, field: string, ctx: ToolExecContext): Promise<string | undefined> {
  try {
    const res = await adoFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitemsbatch?api-version=${API_VERSION}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [id], fields: [field], errorPolicy: "omit" }),
      },
    );
    if (!res.ok) return undefined;
    const value = ((await res.json()) as { value?: unknown } | null)?.value;
    const item = Array.isArray(value) ? (value as (AdoWorkItem | null)[]).find((v) => v?.id === id) : undefined;
    if (!item) return undefined;
    const html = item.fields?.[field];
    return typeof html === "string" ? html : html === undefined || html === null ? "" : undefined;
  } catch {
    return undefined;
  }
}

/** To the model when everything in an addition is already in the field. */
const nothingNewMessage = (id: number): string =>
  `everything in the addition is already in the field on #${id} — nothing new to suggest. Only suggest what is new, ` +
  "or tell the user that it is already there.";

/** A plain person value (uniqueName) from find_person or the project's assignees. */
async function resolvePerson(ctx: ToolExecContext, raw: string): Promise<{ uniqueName: string } | ToolResult> {
  let person = findSeenPerson(ctx, raw);
  if (!person) {
    const people = await loadPeople(ctx);
    if (!Array.isArray(people)) return people;
    person = findCandidate(people, raw);
  }
  return person ?? { ok: false, content: PERSON_NOT_FOUND };
}

/**
 * Suggestion for a field that is not a standard field: the field must exist on
 * the work item's type (list_fields), and the value is checked and normalized by
 * the field's kind (shared/custom-fields). Writes NOTHING.
 */
async function customFieldUpdate(
  id: number,
  field: string,
  rawValue: string,
  rawMode: unknown,
  ctx: ToolExecContext,
): Promise<ToolResult> {
  const missing = await checkWorkItemExists(id, ctx);
  if (missing) return missing;
  const type = await workItemType(id, ctx);
  if (!type) return { ok: false, content: "the work item's type could not be read right now" };
  let fields: Awaited<ReturnType<NonNullable<ToolExecContext["listTypeFields"]>>> = null;
  try {
    fields = await ctx.listTypeFields!(type);
  } catch {
    fields = null;
  }
  if (!fields) return { ok: false, content: "the type's fields could not be read right now" };
  const info = fields.find((f) => f.refName.toLowerCase() === field.toLowerCase());
  if (!info || !info.kind) return { ok: false, content: `the field ${field.slice(0, 200)} does not exist on the type ${type} (see list_fields)` };
  const mode = rawMode === undefined || rawMode === null ? "replace" : rawMode;
  if (mode !== "replace" && mode !== "append") return { ok: false, content: "mode must be 'replace' or 'append'" };
  if (mode === "append" && info.kind !== "html" && info.kind !== "multiline") {
    return { ok: false, content: `${info.name}: append only works in multi-line text fields` };
  }
  if (info.kind === "path") return { ok: false, content: `${info.name}: path fields are not supported for suggestions yet` };
  let raw = rawValue;
  let note = "";
  if (info.kind === "html") {
    // Like the standard fields: HTML becomes markdown, and an addition does not repeat what is already in the field.
    const prepared = prepareHtmlFieldText(rawValue, {
      mode,
      currentHtml: mode === "append" ? await readFieldHtml(id, info.refName, ctx) : undefined,
    });
    if (prepared.nothingNew) return { ok: false, content: nothingNewMessage(id) };
    raw = prepared.text;
    if (prepared.removed > 0) note = ` (${prepared.removed} block(s) already in the field were removed from the addition)`;
  }
  if (info.kind === "person") {
    const person = await resolvePerson(ctx, rawValue);
    if ("ok" in person) return person;
    raw = person.uniqueName;
  }
  const check = checkCustomFieldValue(info.kind, raw, info.allowed);
  if (!check.ok) return { ok: false, content: `${info.name}: ${check.error}` };
  const ref = ctx.needsRef?.(id) ? await readWorkItemRef(id, ctx) : null;
  return {
    ok: true,
    content: PROPOSAL_SHOWN + note,
    customFieldProposal: {
      workItemId: id,
      field: info.refName,
      fieldName: info.name,
      kind: info.kind,
      // The value in input form (date YYYY-MM-DD); the client's writer normalizes it to what is written.
      newValue: info.kind === "date" ? raw.trim() : String(check.value),
      mode,
      ...(info.allowed ? { allowed: info.allowed } : {}),
    },
    ...(ref ? { refs: [ref] } : {}),
  };
}

const MAX_LISTED_FIELDS = 150;
const FIELD_NAME_MAX = 120;

/** list_fields: the fields of the work item's type with kind (field mapping). The field names are data from ADO. */
async function listFields(id: number, ctx: ToolExecContext): Promise<ToolResult> {
  if (!ctx.listTypeFields) return { ok: false, content: "unknown tool" };
  const missing = await checkWorkItemExists(id, ctx);
  if (missing) return missing;
  const type = await workItemType(id, ctx);
  if (!type) return { ok: false, content: "the work item's type could not be read right now" };
  let fields: Awaited<ReturnType<NonNullable<ToolExecContext["listTypeFields"]>>> = null;
  try {
    fields = await ctx.listTypeFields(type);
  } catch {
    fields = null;
  }
  if (!fields) return { ok: false, content: "the type's fields could not be read right now" };
  return {
    ok: true,
    content: JSON.stringify({
      type,
      fields: fields.slice(0, MAX_LISTED_FIELDS).map((f) => ({
        ref: f.refName,
        name: stripFenceMarkers(f.name).replace(/\s+/g, " ").slice(0, FIELD_NAME_MAX),
        kind: f.kind,
        ...(f.allowed ? { allowed: f.allowed.map((a) => stripFenceMarkers(a).slice(0, FIELD_NAME_MAX)) } : {}),
      })),
    }),
  };
}

export function isFieldProposalMode(x: unknown): x is FieldProposalMode {
  return typeof x === "string" && (FIELD_PROPOSAL_MODES as readonly string[]).includes(x);
}

/** The work item's type (within the project, the user's token), or null if it cannot be read. */
async function workItemType(id: number, ctx: ToolExecContext): Promise<string | null> {
  try {
    const res = await adoFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitems/${id}?fields=System.WorkItemType&api-version=${API_VERSION}`,
      { headers: { Authorization: `Bearer ${ctx.token}` } },
    );
    if (!res.ok) return null;
    const type = ((await res.json()) as AdoWorkItem).fields?.["System.WorkItemType"];
    return typeof type === "string" && type !== "" ? type : null;
  } catch (e) {
    logError("chat.tools: type read", e);
    return null;
  }
}

/**
 * The state checked against the type's states (type appearance). Unknown type or no known
 * states → the value is accepted without `allowed` and ADO decides. The WIQL response has
 * only ids (no field values), hence a separate read of the type.
 */
async function checkState(
  id: number,
  value: string,
  ctx: ToolExecContext,
  knownType?: string,
): Promise<{ ok: true; value: string; allowed?: string[] } | { ok: false; content: string }> {
  if (!ctx.listTypeStates) return { ok: true, value };
  const type = knownType || (await workItemType(id, ctx));
  if (!type) return { ok: true, value };
  let states: string[];
  try {
    states = await ctx.listTypeStates(type);
  } catch {
    return { ok: true, value };
  }
  if (states.length === 0) return { ok: true, value };
  const match = states.find((s) => s.toLowerCase() === value.toLowerCase());
  if (!match) {
    return { ok: false, content: `the state "${value}" does not exist for the type ${type}. Valid: ${states.join(", ")}` };
  }
  return { ok: true, value: match, allowed: states.slice(0, MAX_ALLOWED_STATES) };
}

const PERSON_NOT_FOUND = "the person was not found among the project's assignees — use find_person";

async function proposeFieldUpdate(
  rawId: unknown,
  field: string,
  rawValue: string,
  rawMode: unknown,
  ctx: ToolExecContext,
): Promise<ToolResult> {
  const id = parseWorkItemId(rawId);
  if (id === null) return { ok: false, content: "invalid work item id" };
  return fieldUpdate(id, field, rawValue, rawMode, ctx);
}

/**
 * A field value for a work item that does not exist yet (the plan's target "(n)") or for
 * a bulk selection: the same checks as propose_field_update except existence and
 * chip. The state is only checked when the type is known (otherwise ADO decides at run time).
 */
export async function validateFieldValue(
  field: string,
  rawValue: string,
  rawMode: unknown,
  ctx: ToolExecContext,
  knownType: string | undefined,
): Promise<{ ok: true; field: string; newValue: string; mode: FieldProposalMode; displayName?: string } | { ok: false; content: string }> {
  const r = await fieldUpdate(null, field, rawValue, rawMode, ctx, knownType);
  if (!r.ok || !r.fieldProposal) return { ok: false, content: r.content };
  const fp = r.fieldProposal;
  return { ok: true, field: fp.field, newValue: fp.newValue, mode: fp.mode, ...(fp.displayName ? { displayName: fp.displayName } : {}) };
}

/** id null: the work item does not exist yet — no existence check, no chip. */
async function fieldUpdate(
  id: number | null,
  field: string,
  rawValue: string,
  rawMode: unknown,
  ctx: ToolExecContext,
  knownType?: string,
): Promise<ToolResult> {
  // Standard fields in ADO's casing: "system.tags" must never slip past the tag rules via custom fields.
  field = PROPOSAL_FIELDS.find((f) => f.toLowerCase() === field.toLowerCase()) ?? field;
  const kind = proposalFieldKind(field);
  if (!kind) {
    // Custom fields (field mapping): only when the client can show them ("custom-fields").
    if (id !== null && ctx.listTypeFields) return customFieldUpdate(id, field, rawValue, rawMode, ctx);
    return { ok: false, content: "the field is not supported for suggestions" };
  }
  // Tags have no default mode: add or remove must be given.
  const mode = rawMode === undefined || rawMode === null ? (kind === "tags" ? undefined : "replace") : rawMode;
  if (!isFieldProposalMode(mode)) {
    return { ok: false, content: kind === "tags" ? "mode must be 'add' or 'remove'" : "mode must be 'replace' or 'append'" };
  }
  // HTML fields: HTML from the model becomes markdown (cleaned with the allowlist), which the card and the write interpret.
  const check = checkFieldProposal(field, mode, kind === "html" ? prepareHtmlFieldText(rawValue, { mode: "replace" }).text : rawValue);
  if (!check.ok) return { ok: false, content: check.error };
  if (id !== null) {
    const missing = await checkWorkItemExists(id, ctx);
    if (missing) return missing;
  }
  // Append in an HTML field: blocks already in the field are removed from the addition. If the field cannot be read no
  // check is made; the hub does not re-check on Apply (does not fit in the hub's budget).
  let note = "";
  if (id !== null && kind === "html" && mode === "append") {
    const currentHtml = await readFieldHtml(id, field, ctx);
    const prepared = prepareHtmlFieldText(check.value, { mode, currentHtml });
    if (prepared.nothingNew) return { ok: false, content: nothingNewMessage(id) };
    if (prepared.removed > 0) {
      check.value = prepared.text;
      note = ` (${prepared.removed} block(s) already in the field were removed from the addition)`;
    }
  }
  // The card's chip: the target's title if the ref has not already been sent in the message.
  const ref = id !== null && ctx.needsRef?.(id) ? await readWorkItemRef(id, ctx) : null;
  let newValue = check.value;
  let allowed: string[] | undefined;
  let displayName: string | undefined;
  if (kind === "state" && (id !== null || knownType)) {
    const state = await checkState(id ?? 0, newValue, ctx, knownType ?? ref?.type);
    if (!state.ok) return state;
    newValue = state.value;
    allowed = state.allowed;
  }
  if (kind === "person" && newValue !== "") {
    // Only a person already among the project's assignees (find_person).
    // Empty value = remove the assignment, no list needed.
    // …or one that find_person returned in the message (the identity search).
    let person = findSeenPerson(ctx, newValue);
    if (!person) {
      const people = await loadPeople(ctx);
      if (!Array.isArray(people)) return people;
      person = findCandidate(people, newValue);
    }
    if (!person) return { ok: false, content: PERSON_NOT_FOUND };
    newValue = person.uniqueName;
    displayName = person.displayName;
  }
  if (kind === "path") {
    // Only a path that exists in the project, in ADO's casing.
    const path = await resolveProposalPath(field, newValue, ctx);
    if (!path.ok) return path;
    newValue = path.path;
  }
  // The model only gets a short text (as for create suggestions) — the suggestion goes
  // as a UI payload to the client, and nothing is changed until the user has applied it.
  return {
    ok: true,
    content: PROPOSAL_SHOWN + note,
    fieldProposal: {
      id: id ?? 0,
      field,
      newValue,
      mode,
      ...(allowed ? { allowed } : {}),
      ...(displayName !== undefined ? { displayName } : {}),
    },
    ...(ref ? { refs: [ref] } : {}),
    // The checked path becomes a known path (link in the card).
    ...(kind === "path" ? { paths: [{ kind: field === "System.IterationPath" ? ("iteration" as const) : ("area" as const), path: newValue }] } : {}),
  };
}

/** The project's type names; error → [] (unknown — the type is accepted, ADO decides). */
async function projectTypes(ctx: ToolExecContext): Promise<string[]> {
  try {
    return (await ctx.listWorkItemTypes?.()) ?? [];
  } catch {
    return [];
  }
}

/** Validates and normalizes the suggestion. Writes NOTHING — chat.ts sends
 * `createProposal` to the client, and only the user's click creates. */
const ACCEPTANCE_FIELD = "Microsoft.VSTS.Common.AcceptanceCriteria";

async function proposeCreateWorkItem(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const check = checkCreateProposal(args);
  if (!check.ok) return { ok: false, content: check.error };
  const proposal = check.proposal;
  // HTML from the model in description/AC becomes markdown, which the route converts on create (markdownToHtml).
  for (const key of ["description", "acceptanceCriteria"] as const) {
    const text = proposal[key];
    if (text !== undefined) proposal[key] = prepareHtmlFieldText(text, { mode: "replace" }).text;
  }
  const types = await projectTypes(ctx);
  if (types.length > 0) {
    const wanted = proposal.type.toLowerCase();
    const match = types.find((t) => t.toLowerCase() === wanted);
    if (!match) {
      return {
        ok: false,
        content: `the type "${proposal.type}" does not exist in the project. Valid types: ${types.join(", ")}`,
      };
    }
    proposal.type = match;
  }
  // Paths: only ones that exist in the project (in ADO's casing); 'current'/'next' are resolved.
  for (const [key, field] of [["iterationPath", "System.IterationPath"], ["areaPath", "System.AreaPath"]] as const) {
    const raw = proposal[key];
    if (raw === undefined) continue;
    const path = await resolveProposalPath(field, raw, ctx);
    if (!path.ok) return path;
    proposal[key] = path.path;
  }
  // Acceptance criteria only if the type has the field (unknown field list → ADO decides on create).
  if (proposal.acceptanceCriteria !== undefined) {
    // The field mapping's role first (custom field, or null = the type lacks it); unknown → the type's standard field.
    const role = await ctx.resolveFieldRole?.(proposal.type, "acceptance");
    const fields = role === undefined ? await fetchTypeFieldNames(proposal.type, ctx) : null;
    if (role === null || (fields && !fields.has(ACCEPTANCE_FIELD))) {
      return {
        ok: false,
        content: `the type ${proposal.type} has no field for acceptance criteria — leave them out (optionally put the text in the description)`,
      };
    }
  }
  // The flag is only set here (the model's own value is dropped).
  delete proposal.unusualParentType;
  if (proposal.parentId !== undefined) {
    const missing = await checkWorkItemExists(proposal.parentId, ctx);
    if (missing) return missing;
    const parentType = await unusualParentType(proposal.parentId, proposal.type, ctx);
    if (parentType) {
      proposal.unusualParentType = parentType;
      return {
        ok: true,
        content: `${PROPOSAL_SHOWN}. Unusual hierarchy: ${proposal.type} under ${parentType} is not in the project's backlog hierarchy — mention it to the user.`,
        createProposal: proposal,
      };
    }
  }
  return { ok: true, content: PROPOSAL_SHOWN, createProposal: proposal };
}

/**
 * The parent's type when parent → `type` is not in the project's backlog hierarchy
 * (discovered type pairs, not the generator's enabled ones). Only warns, never blocks.
 * Unknown hierarchy, error or unreadable parent type → null (no warning).
 */
async function unusualParentType(parentId: number, type: string, ctx: ToolExecContext): Promise<string | null> {
  if (!ctx.listTypePairs) return null;
  let pairs: readonly TypePair[] | null;
  try {
    pairs = await ctx.listTypePairs();
  } catch (e) {
    logError("chat.tools: type pairs", e);
    return null;
  }
  if (!pairs || pairs.length === 0) return null;
  const parentType = await workItemType(parentId, ctx);
  return parentType && isUnusualHierarchy(pairs, parentType, type) ? parentType : null;
}

/** The suggestion tools give UI payloads (chat.ts shows the whole suggestion) and a short
 * text to the model — they are not cut and give no refs. */
const PROPOSAL_TOOLS: ReadonlySet<string> = new Set([
  "propose_field_update",
  "propose_create_work_item",
  "propose_move_work_items",
  "propose_link",
  "propose_create_node",
  "propose_plan",
  ...REACH_PROPOSAL_TOOL_NAMES,
  ...INSIGHT_PROPOSAL_TOOL_NAMES,
  "ask_user",
]);

/** Tools that list work items: for clients with "list-card" the list is shown as a card (wi-list). */
const LIST_CARD_TOOLS: ReadonlySet<string> = new Set(["search_work_items", "run_saved_query", "get_related_items"]);

/**
 * The work item list as a card, from the UNCUT result and its refs (no extra ADO calls).
 * The model text gets the card's marker first, like the code cards (code-tools.ts withCard), so that
 * the card is only shown where the model places it — an internal lookup is not visible.
 */
function withListCard(name: string, content: string, refs: WorkItemRef[]): Pick<ToolResult, "content" | "codeCard"> {
  if (refs.length === 0 || !content.startsWith("{")) return { content };
  let parsed: { items?: unknown; total?: unknown; count?: unknown; moreAvailable?: unknown; truncated?: unknown; query?: unknown };
  try {
    parsed = JSON.parse(content) as typeof parsed;
  } catch {
    return { content };
  }
  // Assigned to only exists in the search hits; "Name <address>" is shown as the name.
  const assigned = new Map<number, string>();
  for (const it of Array.isArray(parsed.items) ? parsed.items : []) {
    const o = it as { id?: unknown; assignedTo?: unknown } | null;
    const who = typeof o?.assignedTo === "string" ? o.assignedTo.replace(/\s*<[^>]*>$/, "") : "";
    if (typeof o?.id === "number" && who) assigned.set(o.id, who);
  }
  const total = typeof parsed.total === "number" ? parsed.total : typeof parsed.count === "number" ? parsed.count : 0;
  const key = newCardKey();
  const heading = name === "run_saved_query" && typeof parsed.query === "string" ? parsed.query : "";
  const more = parsed.moreAvailable === true || parsed.truncated === true || refs.length > MAX_LIST_ROWS;
  const card: CodeCard = {
    kind: "wi-list",
    key,
    total: Math.max(total, refs.length),
    items: refs.slice(0, MAX_LIST_ROWS).map((r) => {
      const who = assigned.get(r.id);
      return who ? { ...r, assignedTo: who } : { ...r };
    }),
    ...(heading ? { heading } : {}),
    ...(more ? { more: true as const } : {}),
  };
  return { content: `{"card":"[card:${key}]",${content.slice(1)}`, codeCard: card };
}

export async function executeTool(
  name: string,
  argumentsJson: string,
  ctx: ToolExecContext,
): Promise<ToolResult> {
  const result = await dispatchTool(name, argumentsJson, ctx);
  // The documentation tools have their own caps (8 hits of 300 characters, documents 12,000
  // characters, see doc-types.ts) and their own sources: no general cap, no refs.
  // The code tools have their own caps and read budget (code-tools.ts) and give cards, no refs.
  if (PROPOSAL_TOOLS.has(name) || DOC_TOOL_NAMES.has(name) || ADO_DOCS_TOOL_NAMES.has(name) || CODE_TOOL_NAMES.has(name)) return result;
  if (!result.ok) return { ...result, content: capResult(result.content) };
  // Refs and paths are taken from the uncut result: cutting at 6000 characters gives invalid
  // JSON, and then a detailed work item (long description) would end up without a chip.
  const refs = extractWorkItemRefs(name, result.content);
  const listed = ctx.listCards && LIST_CARD_TOOLS.has(name) ? withListCard(name, result.content, refs) : { content: result.content };
  return {
    ...result,
    ...listed,
    content: capResult(listed.content),
    refs,
    paths: extractPathRefs(name, result.content),
  };
}

async function dispatchTool(name: string, argumentsJson: string, ctx: ToolExecContext): Promise<ToolResult> {
  let args: Record<string, unknown>;
  try {
    // A tool without parameters may come with empty arguments (some servers send "" instead of "{}").
    const parsed: unknown = argumentsJson.trim() === "" ? {} : JSON.parse(argumentsJson);
    args =
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
  } catch {
    return { ok: false, content: "invalid arguments" };
  }

  switch (name) {
    case "get_work_item": {
      const id = parseWorkItemId(args.id);
      if (id === null) return { ok: false, content: "invalid work item id" };
      return args.asOf === undefined || args.asOf === "" ? getWorkItem(id, ctx) : getWorkItemAsOf(id, args.asOf, ctx);
    }
    case "search_work_items":
      return searchWorkItems(args, ctx);
    case "get_related_items": {
      const id = parseWorkItemId(args.id);
      if (id === null) return { ok: false, content: "invalid work item id" };
      return getRelatedItems(id, ctx);
    }
    case "propose_field_update": {
      // Priority may come as a number (2); everything else must be text.
      const raw =
        typeof args.newValue === "number" && args.field === "Microsoft.VSTS.Common.Priority"
          ? String(args.newValue)
          : args.newValue;
      if (typeof raw !== "string") return { ok: false, content: "newValue must be text" };
      return proposeFieldUpdate(args.id, String(args.field), raw, args.mode, ctx);
    }
    case "propose_create_work_item":
      return proposeCreateWorkItem(args, ctx);
    case "propose_move_work_items":
      return proposeMoveWorkItems(args, ctx);
    case "propose_link":
      return proposeLink(args, ctx);
    case "find_person":
      return findPerson(args.query, ctx);
    case "list_iterations":
      return listIterations(ctx);
    case "get_iteration_summary": {
      if (typeof args.iteration !== "string" || args.iteration.trim() === "") {
        return { ok: false, content: "give which iteration ('current' or a path)" };
      }
      return getIterationSummary(args.iteration, ctx);
    }
    case "list_areas":
      return listAreas(ctx);
    case "run_saved_query": {
      if (typeof args.name !== "string" || args.name.trim() === "") {
        return { ok: false, content: "give the name of the saved query" };
      }
      return runSavedQuery(args.name, ctx);
    }
    case "get_work_item_comments": {
      const id = parseWorkItemId(args.id);
      if (id === null) return { ok: false, content: "invalid work item id" };
      return getWorkItemComments(id, ctx);
    }
    case "get_work_item_history":
      return getWorkItemHistory(args, ctx);
    case "search_docs":
      return searchDocs(args, ctx);
    case "get_doc":
      return getDoc(args, ctx);
    case "search_ado_docs":
      return searchAdoDocs(args, ctx);
    case "get_ado_doc":
      return getAdoDoc(args, ctx);
    case "list_doc_sources":
      return listDocSources(args, ctx);
    case "propose_create_node":
      return proposeCreateNode(args, ctx);
    case "list_fields": {
      const id = parseWorkItemId(args.id);
      if (id === null) return { ok: false, content: "invalid work item id" };
      return listFields(id, ctx);
    }
    case "propose_plan":
      // Each step goes through the same checks as the individual suggestion tool.
      return proposePlan(args, {
        exec: (tool, a) => dispatchTool(tool, JSON.stringify(a), ctx),
        validateFieldValue: (field, value, mode, type) => validateFieldValue(field, value, mode, ctx, type),
        existingIds: (ids) => existingIds(ids, ctx),
        search: (query) => searchForPlan(query, ctx),
        resolvePath: (field, raw) => resolveProposalPath(field, raw, ctx),
        stateCategories: async () => (await ctx.listStateCategories?.()) ?? null,
      });
    case "ask_user":
      return askUser(args);
    case "list_pull_requests":
    case "get_pull_request":
    case "get_pull_request_diff":
    case "search_code":
    case "get_file":
      return executeCodeTool(name, args, ctx);
    default:
      if (REACH_TOOL_NAMES.has(name)) return executeReachTool(name, args, ctx);
      if (INSIGHT_TOOL_NAMES.has(name)) return executeInsightTool(name, args, ctx);
      return { ok: false, content: "unknown tool" };
  }
}
