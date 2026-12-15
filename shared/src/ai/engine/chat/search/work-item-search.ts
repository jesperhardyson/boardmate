import { ADO_API_VERSION } from "@boardmate/shared";
import { orgKey, type ScopedKey } from "../../auth/caller";
import type { OrgIdentity } from "../../auth/identity";
import { logError } from "@boardmate/shared/src/ai/log-sink";
import { AdoUnavailableError } from "../../workitem/parent-context";
import { broadenedSearchText, searchViaSearchApi, SearchUnavailableError } from "./search-api";
import type { SearchFilters, SearchHit } from "./search-types";
import { broadenedWiqlText, buildChildrenWiql, buildSearchWiql } from "./wiql-builder";
import { adoReadFetch, EVENTUAL_READ } from "../../ado-fetch";

export interface SearchCtx {
  token: string;
  projectId: string;
  /** The verified org: Search availability is cached per org and project (orgKey). */
  org: Pick<OrgIdentity, "id">;
  adoBaseUrl: string;
  searchBaseUrl: string;
  fetchFn: typeof fetch;
  /** The chat's signal (stop aborts the calls); if missing, only the ADO timeout applies. */
  signal?: AbortSignal;
}

/** Why WIQL was used: "filters" = forced by filters or missing free text,
 * "unavailable" = Search is missing (cached or just now 404/501/503),
 * "error" = a temporary Search error/unusable response gave WIQL for the call. */
export type WiqlReason = "filters" | "unavailable" | "error";

/** `broadened`: the exact attempt gave zero hits and the hits come from
 * a broader attempt (see WorkItemSearchService.search). */
export type SearchOutcome =
  | { engine: "search"; hits: SearchHit[]; moreAvailable?: boolean; broadened?: true }
  | { engine: "wiql"; reason: WiqlReason; hits: SearchHit[]; moreAvailable?: boolean; broadened?: true };

const API_VERSION = ADO_API_VERSION;
const UNAVAILABLE_TTL_MS = 5 * 60_000;
const BATCH_FIELDS = [
  "System.Id",
  "System.Title",
  "System.WorkItemType",
  "System.State",
  "System.AssignedTo",
  "System.IterationPath",
];

/**
 * Picks a search engine per call: Search API for plain free text, otherwise WIQL.
 * WIQL is also used when filters that the Search API cannot express exactly are
 * set (iteration, changedWithinDays, notChangedWithinDays, missing, assignedToMe, assignedTo,
 * areaPath) —
 * silently dropping them would give wrong hits, and assignedTo needs WIQL's
 * CONTAINS to match parts of names. Sorting by created (orderBy
 * "created") also forces WIQL: the Search API's sorting is not verified,
 * and "most recently created" must never be the wrong work item. If Search is unavailable for the project
 * (404/501/503) this is cached briefly per org and project and WIQL is used; other Search errors give
 * WIQL for just that call without caching.
 *
 * The WIQL path's response shapes (`wiql`, `workitemsbatch`) are not verified against
 * a live ADO Services/Server instance — the same flagged uncertainty as
 * `type-discovery.ts`. The response is parsed defensively: missing fields become ""/null.
 */
export class WorkItemSearchService {
  private readonly now: () => number;
  private readonly unavailableUntil = new Map<ScopedKey, number>();

  constructor(deps: { now?: () => number } = {}) {
    this.now = deps.now ?? Date.now;
  }

  /**
   * If the exact attempt gives zero hits and there is free text, ONE broader
   * attempt is made with the same engine and the same structured filters: WIQL with the words OR:ed
   * and without words of ≤ 2 characters, Search API with only the 2 longest words. Hits
   * there are marked `broadened`; zero hits or an error there gives the exact result.
   */
  async search(f: SearchFilters, ctx: SearchCtx): Promise<SearchOutcome> {
    const exact = await this.searchOnce(f, ctx);
    if (exact.hits.length > 0 || !f.text) return exact;
    try {
      if (exact.engine === "search") {
        const text = broadenedSearchText(f.text);
        if (text === undefined) return exact;
        const hits = await searchViaSearchApi({ ...f, text }, ctx);
        return hits.length > 0 ? { engine: "search", hits, broadened: true } : exact;
      }
      const text = broadenedWiqlText(f.text);
      if (text === undefined) return exact;
      const { hits, moreAvailable } = await this.searchViaWiql({ ...f, text, textMatch: "any" }, ctx);
      if (hits.length === 0) return exact;
      return { engine: "wiql", reason: exact.reason, hits, ...(moreAvailable ? { moreAvailable } : {}), broadened: true };
    } catch (e) {
      // The exact attempt succeeded: an error in the broader one gives its empty result.
      logError("chat.search.broadened", e);
      return exact;
    }
  }

  private async searchOnce(f: SearchFilters, ctx: SearchCtx): Promise<SearchOutcome> {
    const key = orgKey(ctx.org, ctx.projectId);
    const needsWiql =
      !f.text ||
      f.iteration !== undefined ||
      f.changedWithinDays !== undefined ||
      f.notChangedWithinDays !== undefined ||
      // Missing parent/assignee/sprint can only be expressed in WIQL.
      (f.missing?.length ?? 0) > 0 ||
      f.assignedToMe === true ||
      f.changedByMe === true ||
      f.assignedTo !== undefined ||
      f.areaPath !== undefined ||
      f.orderBy === "created" ||
      // The Search API cannot exclude states: WIQL. Bulk selection for plans: always WIQL.
      (f.excludeStates?.length ?? 0) > 0 ||
      f.forceWiql === true;

    let reason: WiqlReason = "filters";
    if (!needsWiql) {
      reason = "unavailable";
      if (!this.isUnavailable(key)) {
        try {
          const hits = await searchViaSearchApi(f, ctx);
          return { engine: "search", hits };
        } catch (e) {
          if (e instanceof SearchUnavailableError) {
            this.unavailableUntil.set(key, this.now() + UNAVAILABLE_TTL_MS);
          } else {
            // Incl. SearchResponseError: logged, not cached, WIQL for just this call.
            logError("chat.search.searchApi", e);
            reason = "error";
          }
        }
      }
    }
    const { hits, moreAvailable } = await this.searchViaWiql(f, ctx);
    return moreAvailable ? { engine: "wiql", reason, hits, moreAvailable } : { engine: "wiql", reason, hits };
  }

  private isUnavailable(key: ScopedKey): boolean {
    const until = this.unavailableUntil.get(key);
    if (until === undefined) return false;
    if (until > this.now()) return true;
    this.unavailableUntil.delete(key);
    return false;
  }

  private async searchViaWiql(
    f: SearchFilters,
    ctx: SearchCtx,
  ): Promise<{ hits: SearchHit[]; moreAvailable: boolean }> {
    const headers: Record<string, string> = { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" };
    // A list may be slightly stale: the read replica. Not for the plan's bulk selection (forceWiql), whose rows
    // become a change the user approves.
    const queryHeaders = f.forceWiql ? headers : { ...headers, ...EVENTUAL_READ };
    // top + 1 so we can see whether there are more hits than we show.
    const wiqlRes = await adoReadFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/wiql?$top=${f.top + 1}&api-version=${API_VERSION}`,
      { method: "POST", headers: queryHeaders, body: JSON.stringify({ query: buildSearchWiql(f) }), signal: ctx.signal },
    );
    if (!wiqlRes.ok) throw new AdoUnavailableError(wiqlRes.status);

    const wiqlJson = (await wiqlRes.json()) as { workItems?: unknown; workItemRelations?: unknown } | null;
    const allIds = f.missing?.includes("parent")
      ? sourceRowIds(wiqlJson?.workItemRelations)
      : (Array.isArray(wiqlJson?.workItems) ? wiqlJson.workItems : [])
          .map((w) => (w as { id?: unknown } | null)?.id)
          .filter((id): id is number => typeof id === "number");
    // The link query (missing parent) only gives source rows, one per work item, so deduplication does not affect the count.
    let moreAvailable = allIds.length > f.top;
    let ids = allIds.slice(0, f.top);
    if (ids.length === 0) return { hits: [], moreAvailable };
    // The backlog: task-level children right after their parent; top applies to parents and children together.
    let parentOf = new Map<number, number>();
    if (f.childTypes?.length) {
      const withChildren = await this.withChildren(ids, f, ctx, queryHeaders);
      moreAvailable ||= withChildren.ids.length > f.top;
      ids = withChildren.ids.slice(0, f.top);
      parentOf = withChildren.parentOf;
    }

    const batchRes = await adoReadFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitemsbatch?api-version=${API_VERSION}`,
      { method: "POST", headers, body: JSON.stringify({ ids, fields: BATCH_FIELDS }), signal: ctx.signal },
    );
    if (!batchRes.ok) throw new AdoUnavailableError(batchRes.status);

    const batchJson = (await batchRes.json()) as { value?: unknown } | null;
    const items = Array.isArray(batchJson?.value) ? batchJson.value : [];
    const hits: SearchHit[] = [];
    for (const item of items) {
      const hit = toHit(item);
      const parent = hit && parentOf.get(hit.id);
      if (hit) hits.push(parent ? { ...hit, parent } : hit);
    }
    // With children the order (parent, its children, …) carries meaning: follow the id list.
    if (f.childTypes?.length) hits.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    return { hits, moreAvailable };
  }

  /** The parents with their children (childTypes) right after them, without duplicates. */
  private async withChildren(
    parentIds: number[],
    f: SearchFilters,
    ctx: SearchCtx,
    headers: Record<string, string>,
  ): Promise<{ ids: number[]; parentOf: Map<number, number> }> {
    const res = await adoReadFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/wiql?api-version=${API_VERSION}`,
      { method: "POST", headers, body: JSON.stringify({ query: buildChildrenWiql(parentIds, f) }), signal: ctx.signal },
    );
    if (!res.ok) throw new AdoUnavailableError(res.status);
    const relations = ((await res.json()) as { workItemRelations?: unknown } | null)?.workItemRelations;
    const children = new Map<number, number[]>();
    for (const r of Array.isArray(relations) ? relations : []) {
      const rel = r as { rel?: unknown; source?: { id?: unknown } | null; target?: { id?: unknown } | null } | null;
      const source = rel?.source?.id;
      const target = rel?.target?.id;
      // The root rows (rel null, no source) are the parents themselves.
      if (typeof rel?.rel !== "string" || typeof source !== "number" || typeof target !== "number") continue;
      children.set(source, [...(children.get(source) ?? []), target]);
    }
    const out: number[] = [];
    const seen = new Set<number>();
    const parentOf = new Map<number, number>();
    for (const id of parentIds) {
      for (const x of [id, ...(children.get(id) ?? [])]) {
        if (!seen.has(x)) {
          seen.add(x);
          out.push(x);
          if (x !== id) parentOf.set(x, id);
        }
      }
    }
    return { ids: out, parentOf };
  }
}

/**
 * The ids in a link query's source rows (`rel` missing) in response order, without duplicates. With `MODE (DoesNotContain)`
 * there are only source rows; the work item is in `target` (like the root rows in a normal link query), defensively also in `source`.
 */
function sourceRowIds(relations: unknown): number[] {
  const out: number[] = [];
  for (const r of Array.isArray(relations) ? relations : []) {
    const row = r as { rel?: unknown; source?: { id?: unknown } | null; target?: { id?: unknown } | null } | null;
    if (!row || (typeof row.rel === "string" && row.rel !== "")) continue;
    const id = row.target?.id ?? row.source?.id;
    if (typeof id === "number" && Number.isInteger(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

function toHit(item: unknown): SearchHit | null {
  if (typeof item !== "object" || item === null) return null;
  const o = item as { id?: unknown; fields?: unknown };
  const fields = (typeof o.fields === "object" && o.fields !== null ? o.fields : {}) as Record<string, unknown>;
  const str = (k: string): string => (typeof fields[k] === "string" ? (fields[k] as string) : "");
  const id = typeof o.id === "number" ? o.id : typeof fields["System.Id"] === "number" ? fields["System.Id"] : NaN;
  if (!Number.isInteger(id)) return null;

  const raw = fields["System.AssignedTo"];
  const assignedTo =
    typeof raw === "string"
      ? raw || null
      : typeof raw === "object" && raw !== null && typeof (raw as { displayName?: unknown }).displayName === "string"
        ? (raw as { displayName: string }).displayName || null
        : null;

  return {
    id,
    title: str("System.Title"),
    type: str("System.WorkItemType"),
    state: str("System.State"),
    assignedTo,
    iteration: str("System.IterationPath"),
    snippet: "",
  };
}
