import type { FieldRole } from "@boardmate/shared/src/field-roles";
import type { CustomFieldProposal, FieldInfo } from "@boardmate/shared/src/custom-fields";
import type { CreateProposal, DocCapabilities, TypePair, SourceRef, FieldProposalMode, LinkProposal, MoveProposal, NodeProposal, PathRef, WorkItemCard, WorkItemRef } from "@boardmate/shared";
import type { PlanProposal } from "@boardmate/shared/src/plan";
import type { ArtifactLinkProposal, CommentProposal, TestCasesProposal, TestSuiteProposal } from "@boardmate/shared/src/reach";
import type { InsightChart, WikiPageProposal } from "@boardmate/shared/src/insight";
import type { WorkItemSearchService } from "./search/work-item-search";
import type { PersonCandidate } from "../workitem/project-people";
import type { WikiSource } from "../docs/wiki-source";
import type { QuestionCard } from "@boardmate/shared/src/ask-user";
import type { RepoDocsSource } from "../docs/repo-source";
import type { AdoDocsHit, AdoDocsLookup, AdoDocsSection } from "../docs/ado-docs-types";
import type { CodeCard } from "@boardmate/shared";
import type { CodeToolsContext } from "./code-tools";
import type { ProjectFieldInfo } from "../workitem/field-types";
import type { OrgIdentity } from "../auth/identity";

// Shared types and helpers for the chat tools. Lives in its own module so that
// iteration-tools, query-tools and search/* don't need to import tools.ts
// (which imports them in turn) — no import cycles.

/** Orders documentation hits. Key-based, so production uses one that does nothing. */
export interface Reranker {
  /** Indexes into `passages` in new order, or null (off, error, timeout or invalid shape). Never throws. */
  rank(query: string, passages: readonly string[], lang: "en" | "multi"): Promise<number[] | null>;
}

export interface ToolExecContext {
  token: string;
  projectId: string;
  /** The current project's name (the route: the client's SDK context, otherwise ADO's project API). Reads by id compare
   * System.TeamProject with it (outsideProject); without it, that comparison is skipped. */
  projectName?: string;
  /** The verified org and user (the caller): every cache key begins with the org id (scopeKey/orgKey). */
  org: OrgIdentity;
  userId: string;
  /** The caller's hosts (caller.ado.ado and caller.ado.search), never configuration. */
  adoBaseUrl: string;
  searchBaseUrl: string;
  /** caller.ado.analytics (Analytics OData); without it the Analytics tools say Analytics isn't available. */
  analyticsBaseUrl?: string;
  workItemSearch: WorkItemSearchService;
  fetchFn: typeof fetch;
  /** The chat stream's signal: if the user stops (or the connection closes), the
   * tools' ADO calls are aborted. Without it, only the ADO timeout in adoFetch applies. */
  signal?: AbortSignal;
  /** The project's work item types (names) for validating create suggestions. Empty
   * list or missing function = unknown → the type is accepted and ADO decides. */
  listWorkItemTypes?: () => Promise<string[]>;
  /** A type's valid states (names) for validating state suggestions. Empty list,
   * error or missing function = unknown → the value is accepted and ADO decides. */
  listTypeStates?: (type: string) => Promise<string[]>;
  /** The type's writable fields with kind (field mapping); null = unknown. Only for clients with "custom-fields". */
  listTypeFields?: (type: string) => Promise<FieldInfo[] | null>;
  /** The field mapping's role for a type: the field, null = the type lacks the role, undefined = unknown. */
  resolveFieldRole?: (type: string, role: FieldRole) => Promise<string | null | undefined>;
  /** The project's type pairs from the backlog hierarchy (TypeDiscoveryService.knownPairs); null or error = unknown.
   * Create suggestions under an existing parent are flagged when the pair is missing (unusual hierarchy). */
  listTypePairs?: () => Promise<readonly TypePair[] | null>;
  /** The client shows work item cards ("item-card"): only then does get_work_item build the card (role lookups). */
  itemCards?: boolean;
  /** The client shows work item lists as cards ("list-card"): the list tools then return a wi-list card with a marker. */
  listCards?: boolean;
  /** The project's fields (key: lowercase reference name) for history display names and field types; null = unknown. */
  listProjectFields?: () => Promise<Map<string, ProjectFieldInfo> | null>;
  /** The field mapping's text fields across the project's types (free-text search). */
  listTextFields?: () => Promise<string[]>;
  /** Type name → state → ADO's state category (Proposed/InProgress/Resolved/
   * Completed/Removed). null, error or missing function = unknown → the sprint summary
   * falls back to a list of common closed state names. */
  listStateCategories?: () => Promise<ReadonlyMap<string, Readonly<Record<string, string>>> | null>;
  /** The project's people from existing AssignedTo values (cached per project).
   * Without it, the list is fetched directly (no cache). */
  listPeople?: () => Promise<PersonCandidate[]>;
  /** The signed-in user ("assign to me"). Missing if connectionData did not return the name. */
  currentUser?: PersonCandidate;
  /** Person search in ADO's identities (vso.identity), bound to the user.
   * If missing, or if it answers "unavailable", only the project's people are used. */
  searchIdentities?: (query: string) => Promise<PersonCandidate[] | "unavailable">;
  /** People that find_person returned in this turn (key: lowercase uniqueName).
   * An assignment suggestion may also pick among them. A new object per turn. */
  seenPeople?: Map<string, PersonCandidate>;
  /** The project's iteration/area paths (cached per user and
   * project). Without it, the list is fetched directly (no cache). */
  listPaths?: (kind: "iteration" | "area") => Promise<string[]>;
  /** Should the field suggestion read the target's ref (title/type/state)? The chat loop answers
   * no when the ref was already sent in this turn. Without it, no ref is read. */
  needsRef?: (id: number) => boolean;
  /** The grounding check (chat/grounding.ts): whether a work item id was returned by a tool (or written by the user) in this
   * request. Suggestions that write the model's text somewhere (a wiki page) refuse ungrounded ids. */
  isGrounded?: (id: number) => boolean;
  /** The project's documentation for search_docs/get_doc. Only set for clients
   * with "sources"; without it, the tools answer that the documentation is not available. */
  docs?: DocToolsContext;
  /** Code and pull requests. Only set for clients with "code" when the project has code turned on. */
  code?: CodeToolsContext;
}

/** Sources and capabilities for the documentation tools (one per turn). */
export interface DocToolsContext {
  caps: DocCapabilities;
  userId: string;
  /** resolveUrl: a pasted wiki link → a ref (get_doc's url); missing → links are not resolved. */
  wiki: Pick<WikiSource, "search" | "read" | "overview"> & Partial<Pick<WikiSource, "resolveUrl">>;
  repo: Pick<RepoDocsSource, "search" | "read" | "overview">;
  reranker: Reranker;
  /** Microsoft's Azure DevOps Services documentation (local index). Without it, search_ado_docs does not exist. */
  adoDocs?: { search(query: string, top: number): AdoDocsHit[]; read(q: AdoDocsLookup): AdoDocsSection | null };
  /** The turn's read budget (characters of document content), shared by all doc tools. */
  budget: DocBudget;
}

/** Shared counter per turn; the tools decrease `remaining`. */
export interface DocBudget {
  remaining: number;
}

export interface ToolResult {
  ok: boolean;
  content: string;
  /** Work item metadata for chips, picked from the UNTRUNCATED result in
   * `executeTool` (truncated content is often invalid JSON). */
  refs?: WorkItemRef[];
  /** Iteration/area paths for clickable paths, also from the untruncated
   * result. */
  paths?: PathRef[];
  /** The work item card from get_work_item (the item chunk, only clients with "item-card"). Never model context. */
  card?: WorkItemCard;
  /** The card from a code tool (the code-card chunk, only clients with "code") or the work item list (wi-list,
   * only clients with "list-card"). Never model context. */
  codeCard?: CodeCard;
  /** Sources for the sources chunk (only if the client declared "sources"). Never model context. */
  sources?: SourceRef[];
  /** UI payload from propose_create_work_item (chat.ts sends it as a
   * create-proposal chunk). Never model context. */
  createProposal?: CreateProposal;
  /** UI payload from propose_field_update (chat.ts turns it into a proposal or
   * field-append chunk). Never model context. */
  fieldProposal?: {
    id: number;
    field: string;
    newValue: string;
    mode: FieldProposalMode;
    allowed?: string[];
    /** Only System.AssignedTo with a person: the candidate's displayName. */
    displayName?: string;
  };
  /** UI payload from propose_move_work_items (move-proposal chunk). */
  moveProposal?: MoveProposal;
  /** UI payload from propose_link (link-proposal chunk). */
  linkProposal?: LinkProposal;
  /** UI payload from propose_create_node (node-proposal chunk). */
  nodeProposal?: NodeProposal;
  /** UI payload for a custom field (field-proposal-v2), only for clients with "custom-fields". */
  customFieldProposal?: CustomFieldProposal;
  /** UI payload from propose_plan (plan-proposal chunk). */
  planProposal?: PlanProposal;
  /** UI payloads from propose_comment, propose_artifact_link, propose_add_test_cases_to_suite and
   * propose_create_test_suite (their own chunk types, only to clients with "ado-reach"). */
  commentProposal?: CommentProposal;
  artifactLinkProposal?: ArtifactLinkProposal;
  testCasesProposal?: TestCasesProposal;
  testSuiteProposal?: TestSuiteProposal;
  /** The Analytics tools' chart (the analytics-chart chunk) and propose_wiki_page's payload (wiki-page-proposal), only
   * to clients with "ado-insight". Never model context. */
  chart?: InsightChart;
  wikiPageProposal?: WikiPageProposal;
  /** ask_user's question card (the question-card chunk), only to clients with "ask-user". Never model context. */
  questionCard?: QuestionCard;
  /** Ids the tool refused because they belong to another project (outsideProject). The chat loop never
   * shows them as chips. Never model context. */
  foreignIds?: number[];
}

// Owner decision 2026-10-27: the chat only reads and suggests changes to work items in the CURRENT project —
// another project's work item is never shown, suggested or changed, although GET workitems/{id} is not filtered
// on the project (it answers for the whole organization). The suggestions and the history already check with a
// project-scoped WIQL (existingIds/checkWorkItemExists); the reads compare System.TeamProject with this.

/** The tool error for a work item in another project. */
export function notInProjectResult(id: number): ToolResult {
  return { ok: false, content: `#${id} is not in this project — only work items in the current project can be used`, foreignIds: [id] };
}

/** True when a work item's System.TeamProject is known and is not the current project (case-insensitive, like ADO). */
export function outsideProject(teamProject: unknown, ctx: Pick<ToolExecContext, "projectName">): boolean {
  return (
    typeof ctx.projectName === "string" &&
    ctx.projectName !== "" &&
    typeof teamProject === "string" &&
    teamProject !== "" &&
    teamProject.toLowerCase() !== ctx.projectName.toLowerCase()
  );
}

/** Fields that workitemsbatch fetches for the light list summaries (`summarize`). */
export const SUMMARY_FIELDS = ["System.Id", "System.Title", "System.WorkItemType", "System.State"];

/** Tells apart "does not exist", "no permission", "invalid value" and "ADO
 * is not responding" — the system prompt tells the model to search when something
 * is not found, so a temporary ADO outage must never look like the work item
 * is missing, and a rejected value (400, e.g. an area/iteration path that
 * does not exist) must never look like an outage. */
export function adoFailure(status: number, notFound: string): ToolResult {
  if (status === 404) return { ok: false, content: notFound };
  if (status === 401 || status === 403) {
    return { ok: false, content: "no permission to access the requested resource in the project" };
  }
  if (status === 400) {
    return {
      ok: false,
      content:
        "the call could not run because Azure DevOps rejected a value as invalid (status 400) — " +
        "check e.g. area/iteration (use list_areas/list_iterations for valid paths)",
    };
  }
  return {
    ok: false,
    content:
      `Azure DevOps is not responding right now (status ${status}) — temporary error, it does ` +
      "NOT mean the work item is missing; ask the user to try again in a moment",
  };
}

export function escapeWiqlString(s: string): string {
  return s.replace(/'/g, "''");
}

export interface AdoWorkItem {
  id: number;
  fields?: Record<string, unknown>;
  relations?: { rel: string; url: string }[];
}

export function summarize(item: AdoWorkItem): Record<string, unknown> {
  return {
    id: item.id,
    title: item.fields?.["System.Title"] ?? "",
    type: item.fields?.["System.WorkItemType"] ?? "",
    state: item.fields?.["System.State"] ?? "",
  };
}

/** Positive integer, or numeric string like "5" / "#5". Anything else → null. */
export function parseWorkItemId(raw: unknown): number | null {
  const n =
    typeof raw === "number" ? raw : typeof raw === "string" && /^\s*#?\d+\s*$/.test(raw) ? Number(raw.replace(/[#\s]/g, "")) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const PARENT_LINK = "System.LinkTypes.Hierarchy-Reverse";

/** The parent from the relations (the last URL segment is the id), otherwise null. */
export function parentIdOf(item: AdoWorkItem): number | null {
  const rel = (item.relations ?? []).find((r) => r?.rel === PARENT_LINK);
  if (typeof rel?.url !== "string") return null;
  return parseWorkItemId(rel.url.split("/").pop());
}
