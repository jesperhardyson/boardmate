import {
  ADO_API_VERSION,
  checkFieldProposal,
  LINK_RELS,
  MAX_MOVE_ITEMS,
  proposalFieldKind,
  relationTargetId,
  type LinkProposal,
  type MoveProposalItem,
  type PathRef,
  type WorkItemRef,
} from "@boardmate/shared";
import { AdoUnavailableError } from "../workitem/parent-context";
import { fetchProjectPaths, type PathKind } from "../workitem/project-paths";
import {
  iterationKeyword,
  nextAfterTarget,
  NO_SPRINT_MESSAGE,
  noSprintAfterMessage,
  resolveIterationKeyword,
  resolveNextAfter,
} from "./iteration-resolve";
import { adoFailure, parseWorkItemId, type AdoWorkItem, type ToolExecContext, type ToolResult } from "./tool-common";
import { logError } from "@boardmate/shared/src/ai/log-sink";
import { adoFetch } from "../ado-fetch";

// Iteration/area as suggestions, moving several work items, and links. Everything
// here is reads with the user's token — nothing is written. The suggestions go as
// UI payload to the client and are written only once the user has approved.

const API_VERSION = ADO_API_VERSION;
/** The tool result to the model when a suggestion is shown. */
export const PROPOSAL_SHOWN = "the suggestion is shown to the user, who can review and approve it";
/** At most this many suggestions of nearest paths. */
const MAX_SUGGESTIONS = 10;
/** At most this many candidates (root, children, related, ids) are existence-checked. */
const MAX_MOVE_CANDIDATES = 200;

type Failure = { ok: false; content: string };
const fail = (content: string): Failure => ({ ok: false, content });

const kindOf = (field: string): PathKind => (field === "System.IterationPath" ? "iteration" : "area");
const LIST_TOOL: Record<PathKind, string> = { iteration: "list_iterations", area: "list_areas" };
const KIND_LABEL: Record<PathKind, string> = { iteration: "the iteration", area: "the area" };

/** The path as segments: leading/trailing and double `\` removed, segments trimmed. */
const segments = (raw: string): string[] =>
  raw
    .split(/\\+/)
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Nearest paths for an unknown path: same leaf name, then paths that
 * contain the leaf name, then leaf names that share a word (≥ 2 characters) or
 * start the same way. No similarity → the first paths (tree order). At most 10.
 */
export function suggestPaths(paths: readonly string[], raw: string): string[] {
  const leaf = (segments(raw).pop() ?? "").toLowerCase();
  const words = leaf.split(/\s+/).filter((w) => w.length >= 2);
  const score = (p: string): number | null => {
    const lower = p.toLowerCase();
    const pLeaf = lower.split("\\").pop() ?? "";
    if (leaf !== "" && pLeaf === leaf) return 0;
    if (leaf !== "" && lower.includes(leaf)) return 1;
    if (words.some((w) => pLeaf.includes(w)) || (leaf.length >= 3 && pLeaf.startsWith(leaf.slice(0, 3)))) return 2;
    return null;
  };
  const scored = paths
    .map((p, i) => ({ p, i, s: score(p) }))
    .filter((x): x is { p: string; i: number; s: number } => x.s !== null)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.p);
  return (scored.length > 0 ? scored : paths).slice(0, MAX_SUGGESTIONS);
}

/** The project's paths of one kind (the cache if present), or a tool error. */
export async function loadPaths(kind: PathKind, ctx: ToolExecContext): Promise<string[] | Failure> {
  try {
    return ctx.listPaths
      ? await ctx.listPaths(kind)
      : await fetchProjectPaths({ adoBaseUrl: ctx.adoBaseUrl, projectId: ctx.projectId, token: ctx.token, fetchFn: ctx.fetchFn }, kind);
  } catch (e) {
    if (e instanceof AdoUnavailableError) return adoFailure(e.status, "the project's paths were not found") as Failure;
    logError("chat.move-link-tools: paths", e);
    return fail("the project's paths could not be fetched right now (temporary error)");
  }
}

/**
 * The path for an iteration/area field, checked against the project's
 * real paths: case-insensitive match, in ADO's casing. "current"/
 * "next" (iteration only) are resolved first via teamsettings. Unknown → ok:false with
 * at most 10 nearest paths.
 */
export async function resolveProposalPath(field: string, raw: string, ctx: ToolExecContext): Promise<{ ok: true; path: string } | Failure> {
  const kind = kindOf(field);
  let wanted = raw;
  const after = kind === "iteration" ? nextAfterTarget(raw) : null;
  const keyword = kind === "iteration" && !after ? iterationKeyword(raw) : null;
  if (after) {
    // "next after <path>": the sprint after a named sprint ("finish sprint 11").
    const resolved = await resolveNextAfter(after, ctx);
    if (resolved === null) return fail(noSprintAfterMessage(after));
    if (typeof resolved !== "string") return resolved as Failure;
    wanted = resolved;
  } else if (keyword) {
    const resolved = await resolveIterationKeyword(keyword, ctx);
    if (resolved === null) return fail(NO_SPRINT_MESSAGE[keyword]);
    if (typeof resolved !== "string") return resolved as Failure;
    wanted = resolved;
  }
  const paths = await loadPaths(kind, ctx);
  if (!Array.isArray(paths)) return paths;
  const parts = segments(wanted);
  const byLower = new Map(paths.map((p) => [p.toLowerCase(), p]));
  // Copied from classificationnodes: "Project\Iteration\Sprint 5".
  const withoutGroup = parts.length > 2 && parts[1].toLowerCase() === kind ? [parts[0], ...parts.slice(2)] : null;
  const hit = byLower.get(parts.join("\\").toLowerCase()) ?? (withoutGroup && byLower.get(withoutGroup.join("\\").toLowerCase()));
  if (hit) return { ok: true, path: hit };
  return fail(
    `${KIND_LABEL[kind]} "${parts.join("\\")}" does not exist in the project. Nearest: ${JSON.stringify(suggestPaths(paths, wanted))} — ` +
      `use ${LIST_TOOL[kind]} for valid paths and never make up a path`,
  );
}

const authJson = (ctx: ToolExecContext) => ({ Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" });
const witBase = (ctx: ToolExecContext) => `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit`;

/**
 * Which of the ids exist in THIS project: a project-scoped WIQL with
 * `[System.Id] IN (...)` (only integers in the query). Errors block — a bulk change
 * is never sent unchecked.
 */
export async function existingIds(ids: readonly number[], ctx: ToolExecContext): Promise<Set<number> | Failure> {
  const res = await adoFetch(ctx.fetchFn, `${witBase(ctx)}/wiql?api-version=${API_VERSION}`, {
    method: "POST",
    headers: authJson(ctx),
    body: JSON.stringify({
      query: `SELECT [System.Id] FROM WorkItems WHERE [System.Id] IN (${ids.join(", ")}) AND [System.TeamProject] = @project`,
    }),
  });
  if (!res.ok) return adoFailure(res.status, "the work items were not found in the project") as Failure;
  const items = ((await res.json().catch(() => null)) as { workItems?: unknown } | null)?.workItems;
  if (!Array.isArray(items)) return fail("unexpected response from Azure DevOps — could not check the work items");
  const wanted = new Set(ids);
  return new Set(items.map((w) => (w as { id?: unknown } | null)?.id).filter((id): id is number => wanted.has(id as number)));
}

/** The work item's relations (the user's token), or a tool error. */
async function readRelations(id: number, ctx: ToolExecContext): Promise<{ rel: string; url: string }[] | Failure> {
  const res = await adoFetch(ctx.fetchFn, `${witBase(ctx)}/workitems/${id}?$expand=relations&api-version=${API_VERSION}`, {
    headers: { Authorization: `Bearer ${ctx.token}` },
  });
  if (!res.ok) return adoFailure(res.status, `work item #${id} was not found in the project`) as Failure;
  const relations = ((await res.json().catch(() => null)) as AdoWorkItem | null)?.relations;
  return Array.isArray(relations) ? relations.filter((r) => typeof r?.rel === "string" && typeof r.url === "string") : [];
}

const targetsOf = (relations: readonly { rel: string; url: string }[], rel: string): number[] =>
  relations.filter((r) => r.rel === rel).map((r) => relationTargetId(r.url)).filter((id): id is number => id !== null);

const hashList = (ids: readonly number[]) => ids.map((id) => `#${id}`).join(", ");
const str = (x: unknown): string => (typeof x === "string" ? x : "");

/**
 * propose_move_work_items: the target set is the root + children (Hierarchy-Forward,
 * one level) and related (Related) on request, and/or ids — unique, in that
 * order. Each id is existence-checked in the project (one WIQL); unknown and
 * foreign ones are dropped and reported. Cap 25. Work items already in the
 * path are dropped. Titles and current path are read in one batch read.
 */
export async function proposeMoveWorkItems(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const field = String(args.field);
  if (proposalFieldKind(field) !== "path") return fail("field must be System.IterationPath or System.AreaPath");
  const check = checkFieldProposal(field, "replace", typeof args.value === "string" ? args.value : "");
  if (!check.ok) return fail(check.error);
  if (args.ids !== undefined && !Array.isArray(args.ids)) return fail("ids must be a list of work item ids");
  const rootId = args.rootId === undefined || args.rootId === null ? null : parseWorkItemId(args.rootId);
  if (args.rootId !== undefined && args.rootId !== null && rootId === null) return fail("invalid rootId");
  const rawIds = (args.ids as unknown[] | undefined) ?? [];
  const ids = rawIds.map(parseWorkItemId);
  const invalid = rawIds.filter((_, i) => ids[i] === null);
  if (rootId === null && ids.every((id) => id === null)) return fail("give rootId and/or ids");

  const path = await resolveProposalPath(field, check.value, ctx);
  if (!path.ok) return path;

  const candidates: number[] = [];
  if (rootId !== null) {
    candidates.push(rootId);
    if (args.includeChildren === true || args.includeRelated === true) {
      const relations = await readRelations(rootId, ctx);
      if (!Array.isArray(relations)) return relations;
      if (args.includeChildren === true) candidates.push(...targetsOf(relations, LINK_RELS.child));
      if (args.includeRelated === true) candidates.push(...targetsOf(relations, LINK_RELS.related));
    }
  }
  for (const id of ids) if (id !== null) candidates.push(id);
  const unique = [...new Set(candidates)].slice(0, MAX_MOVE_CANDIDATES);

  const found = await existingIds(unique, ctx);
  if (!(found instanceof Set)) return found;
  if (rootId !== null && !found.has(rootId)) return fail(`work item #${rootId} does not exist in the project`);
  const missing = unique.filter((id) => !found.has(id));
  const present = unique.filter((id) => found.has(id));
  const kept = present.slice(0, MAX_MOVE_ITEMS);
  const overCap = present.length - kept.length;
  if (kept.length === 0) return fail(`none of the work items exist in the project (${hashList(missing)})`);

  const res = await adoFetch(ctx.fetchFn, `${witBase(ctx)}/workitemsbatch?api-version=${API_VERSION}`, {
    method: "POST",
    headers: authJson(ctx),
    body: JSON.stringify({
      ids: kept,
      fields: ["System.Id", "System.Title", "System.WorkItemType", "System.State", field],
      errorPolicy: "omit",
    }),
  });
  if (!res.ok) return adoFailure(res.status, "the work items could not be read") as Failure;
  const value = ((await res.json().catch(() => null)) as { value?: unknown } | null)?.value;
  const byId = new Map<number, Record<string, unknown>>();
  for (const it of Array.isArray(value) ? (value as (AdoWorkItem | null)[]) : []) {
    if (it && typeof it.id === "number" && it.fields) byId.set(it.id, it.fields);
  }
  const items: MoveProposalItem[] = [];
  const refs: WorkItemRef[] = [];
  const already: number[] = [];
  // Omitted by the batch read (e.g. deleted or no read access since the WIQL).
  const unread: number[] = [];
  for (const id of kept) {
    const f = byId.get(id);
    if (!f) {
      unread.push(id);
      continue;
    }
    const current = str(f[field]);
    // includeAlreadyThere: the plan's move to a new sprint is validated with the node's parent,
    // so work items already there should be included (harmless even from the model: a no-op write).
    if (args.includeAlreadyThere !== true && current.toLowerCase() === path.path.toLowerCase()) {
      already.push(id);
      continue;
    }
    const item = { id, title: str(f["System.Title"]), type: str(f["System.WorkItemType"]), current };
    items.push(item);
    refs.push({ id, title: item.title, type: item.type, state: str(f["System.State"]) });
  }
  if (items.length === 0) {
    return fail(
      already.length > 0
        ? `all the work items are already in ${KIND_LABEL[kindOf(field)]} ${path.path}`
        : `the work items could not be read (${hashList(unread)})`,
    );
  }

  const notes: string[] = [`${items.length} work items`];
  if (missing.length > 0) notes.push(`not in the project and not included: ${hashList(missing)}`);
  if (invalid.length > 0) notes.push(`invalid ids dropped: ${invalid.length}`);
  if (unread.length > 0) notes.push(`could not be read and not included: ${hashList(unread)}`);
  if (already.length > 0) notes.push(`already there: ${hashList(already)}`);
  if (overCap > 0) notes.push(`the cap is ${MAX_MOVE_ITEMS} work items — ${overCap} more were not included`);
  const kind = kindOf(field);
  const paths: PathRef[] = [{ kind, path: path.path }, ...items.map((i) => ({ kind, path: i.current }))].filter(
    (p, i, all) => p.path !== "" && all.findIndex((q) => q.path === p.path) === i,
  );
  return {
    ok: true,
    content: `${PROPOSAL_SHOWN} (${notes.join("; ")})`,
    moveProposal: { field, value: path.path, items },
    refs,
    paths,
  };
}

const LINK_TYPES = Object.keys(LINK_RELS);

/**
 * propose_link: both work items must exist in the project (one WIQL), no
 * self-link. Add: the link must not already exist, and the child (the source for
 * parent, the target for child) must not already have a parent — ADO allows only
 * one. Remove: the link must exist. The relation's index is read only at
 * approval (the client), never here and never from the model.
 */
export async function proposeLink(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const sourceId = parseWorkItemId(args.sourceId);
  const targetId = parseWorkItemId(args.targetId);
  if (sourceId === null || targetId === null) return fail("invalid work item id");
  if (sourceId === targetId) return fail("a work item cannot be linked to itself");
  const type = args.type;
  if (typeof type !== "string" || !LINK_TYPES.includes(type)) return fail("type must be 'child', 'parent' or 'related'");
  const action = args.action ?? "add";
  if (action !== "add" && action !== "remove") return fail("action must be 'add' or 'remove'");
  const proposal: LinkProposal = { sourceId, targetId, type: type as LinkProposal["type"], action };

  const found = await existingIds([sourceId, targetId], ctx);
  if (!(found instanceof Set)) return found;
  const missing = [sourceId, targetId].filter((id) => !found.has(id));
  if (missing.length > 0) return fail(`${hashList(missing)} does not exist in the project`);

  const relations = await readRelations(sourceId, ctx);
  if (!Array.isArray(relations)) return relations;
  const rel = LINK_RELS[proposal.type];
  const exists = targetsOf(relations, rel).includes(targetId);
  if (action === "remove") {
    if (!exists) return fail(`the link does not exist between #${sourceId} and #${targetId}`);
  } else {
    if (exists) return fail(`the link already exists between #${sourceId} and #${targetId}`);
    if (proposal.type !== "related") {
      // The child is the source for parent, the target for child.
      const childId = proposal.type === "parent" ? sourceId : targetId;
      const childRelations = childId === sourceId ? relations : await readRelations(childId, ctx);
      if (!Array.isArray(childRelations)) return childRelations;
      const parent = targetsOf(childRelations, LINK_RELS.parent)[0];
      if (parent !== undefined) {
        return fail(
          `#${childId} already has a parent (#${parent}) — Azure DevOps allows only one; remove that link first if the user wants to change it`,
        );
      }
    }
  }
  return { ok: true, content: PROPOSAL_SHOWN, linkProposal: proposal };
}
