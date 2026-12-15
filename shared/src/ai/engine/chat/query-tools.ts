import { ADO_API_VERSION, ADO_API_VERSION_COMMENTS, stripImages } from "@boardmate/shared";
import { adoFailure, notInProjectResult, outsideProject, summarize, SUMMARY_FIELDS, type ToolExecContext, type ToolResult } from "./tool-common";
import { adoFetch, adoReadFetch, EVENTUAL_READ } from "../ado-fetch";
import { stripBlocks } from "@boardmate/shared/src/ai/html-lines";
import { existingIds } from "./move-link-tools";

// The response shapes for wit/queries, wiql/{id}, workitemsbatch and comments below
// are built from ADO's documentation and are not live-verified against a real
// organization. All parsing is therefore defensive: an unexpected shape gives an empty
// list/explanation, never a crash.

const API_VERSION = ADO_API_VERSION;
// The comments API exists only as a preview version (not GA) — may change or
// disappear; not live-verified.
const COMMENTS_API_VERSION = ADO_API_VERSION_COMMENTS;
const QUERY_LOOKUP_TOP = 5;
const QUERY_ITEMS_CAP = 20;
const COMMENTS_TOP = 10;

const authHeaders = (ctx: ToolExecContext) => ({ Authorization: `Bearer ${ctx.token}` });
const ok = (payload: unknown): ToolResult => ({ ok: true, content: JSON.stringify(payload) });
const str = (x: unknown): string => (typeof x === "string" ? x : "");

interface AdoQueryHit {
  id?: unknown;
  name?: unknown;
  isFolder?: unknown;
}

/** Exact name match (case-insensitive), otherwise the first hit. Folders are skipped. */
function pickQuery(body: unknown, name: string): { id: string; name: string } | null {
  const value = (body as { value?: unknown } | null)?.value;
  if (!Array.isArray(value)) return null;
  const candidates = (value as AdoQueryHit[]).filter(
    (q) => typeof q === "object" && q !== null && q.isFolder !== true && str(q.id) !== "",
  );
  const wanted = name.trim().toLowerCase();
  const hit = candidates.find((q) => str(q.name).toLowerCase() === wanted) ?? candidates[0];
  return hit ? { id: str(hit.id), name: str(hit.name) } : null;
}

const idOf = (x: unknown): unknown => (typeof x === "object" && x !== null ? (x as { id?: unknown }).id : undefined);

/** Flat queries give `workItems`, tree/link queries `workItemRelations` (unique target ids). */
function extractIds(body: unknown): number[] {
  const b = body as { workItems?: unknown; workItemRelations?: unknown } | null;
  let raw: unknown[] = [];
  if (Array.isArray(b?.workItems)) {
    raw = b.workItems.map(idOf);
  } else if (Array.isArray(b?.workItemRelations)) {
    raw = b.workItemRelations.map((r) => idOf((r as { target?: unknown } | null)?.target));
  }
  return [...new Set(raw.filter((n): n is number => typeof n === "number"))];
}

export async function runSavedQuery(name: string, ctx: ToolExecContext): Promise<ToolResult> {
  if (name.trim() === "") return { ok: false, content: "give the name of the saved query" };

  const lookup = await adoReadFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/queries?$filter=${encodeURIComponent(name)}&$top=${QUERY_LOOKUP_TOP}&api-version=${API_VERSION}`,
    { headers: authHeaders(ctx) },
  );
  if (!lookup.ok) return adoFailure(lookup.status, "saved queries not found in the project");
  const query = pickQuery(await lookup.json().catch(() => null), name);
  if (!query) {
    return { ok: false, content: `found no saved query with that name (search term: "${name}")` };
  }

  const run = await adoReadFetch(
    ctx.fetchFn,
    // $top = cap + 1 so we can see whether the query has more hits than we show.
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/wiql/${encodeURIComponent(query.id)}?$top=${QUERY_ITEMS_CAP + 1}&api-version=${API_VERSION}`,
    // A list may be slightly stale: the read replica (the project filter below stays strongly consistent).
    { headers: { ...authHeaders(ctx), ...EVENTUAL_READ } },
  );
  if (!run.ok) return adoFailure(run.status, "the saved query was not found in the project");
  const rawIds = extractIds(await run.json().catch(() => null));
  // A saved query can span several projects: only work items in THIS project are shown
  // (the same project-scoped WIQL as the suggestions' existence check). Error → no hits.
  let allIds = rawIds;
  if (rawIds.length > 0) {
    const inProject = await existingIds(rawIds, ctx);
    if (!(inProject instanceof Set)) return inProject;
    allIds = rawIds.filter((id) => inProject.has(id));
  }
  const ids = allIds.slice(0, QUERY_ITEMS_CAP);

  let items: Record<string, unknown>[] = [];
  if (ids.length > 0) {
    const batch = await adoReadFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitemsbatch?api-version=${API_VERSION}`,
      {
        method: "POST",
        headers: { ...authHeaders(ctx), "Content-Type": "application/json" },
        body: JSON.stringify({
          ids,
          fields: SUMMARY_FIELDS,
        }),
      },
    );
    if (!batch.ok) return adoFailure(batch.status, "could not fetch the query's hits");
    const value = ((await batch.json().catch(() => null)) as { value?: unknown } | null)?.value;
    items = Array.isArray(value) ? (value as Parameters<typeof summarize>[0][]).map(summarize) : [];
  }

  const payload: Record<string, unknown> = { query: query.name || name, total: allIds.length, items };
  if (rawIds.length > QUERY_ITEMS_CAP) {
    // With $top only cap + 1 ids come back, so total is then a minimum.
    payload.truncated = true;
    payload.note = `the query has more than ${QUERY_ITEMS_CAP} hits — only the first ${QUERY_ITEMS_CAP} are shown and total is a minimum`;
  }
  return ok(payload);
}

/** Removes tags, decodes the most common entities and compresses whitespace.
 * &amp; is decoded last so that "&amp;lt;" becomes "&lt;" and not "<". Linear time:
 * script/style via `stripBlocks` and tags without `<` inside (no backtracking regexes). */
export function stripHtml(html: string): string {
  // Images out first (quoted attributes can contain ">"): no address reaches the model.
  return stripBlocks(stripImages(html))
    .replace(/<[^<>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

interface AdoComment {
  text?: unknown;
  createdDate?: unknown;
  createdBy?: { displayName?: unknown } | null;
}

/** The work item's System.TeamProject (one field); any error → undefined. */
async function teamProjectOf(id: number, ctx: ToolExecContext): Promise<unknown> {
  try {
    const res = await adoFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitems/${id}?fields=System.TeamProject&api-version=${API_VERSION}`,
      { headers: authHeaders(ctx) },
    );
    if (!res.ok) return undefined;
    return ((await res.json().catch(() => null)) as { fields?: Record<string, unknown> } | null)?.fields?.["System.TeamProject"];
  } catch {
    return undefined;
  }
}

export async function getWorkItemComments(id: number, ctx: ToolExecContext): Promise<ToolResult> {
  if (!Number.isInteger(id) || id <= 0) return { ok: false, content: "invalid work item id" };

  // Another project's comments are never read (owner decision 2026-10-27): the item's project is read in
  // parallel (one field) when the current project's name is known. A failed read only skips the check.
  const [res, project] = await Promise.all([
    adoReadFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workItems/${id}/comments?$top=${COMMENTS_TOP}&order=desc&api-version=${COMMENTS_API_VERSION}`,
      { headers: authHeaders(ctx) },
    ),
    ctx.projectName ? teamProjectOf(id, ctx) : Promise.resolve(undefined),
  ]);
  if (outsideProject(project, ctx)) return notInProjectResult(id);
  if (!res.ok) return adoFailure(res.status, "work item not found in the project");
  const raw = ((await res.json().catch(() => null)) as { comments?: unknown } | null)?.comments;
  const list = Array.isArray(raw) ? (raw as AdoComment[]).filter((c) => typeof c === "object" && c !== null) : [];
  // `order=desc` asks ADO for the latest comments first (otherwise $top=10 may give the
  // 10 oldest in a long thread) — the parameter is not live-verified. The sorting in
  // code is a safety net since we don't trust the API's order.
  const comments = list
    .map((c) => ({
      author: str(c.createdBy?.displayName) || null,
      date: str(c.createdDate),
      text: stripHtml(str(c.text)),
    }))
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  return ok({ comments });
}
