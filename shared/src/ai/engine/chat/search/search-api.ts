import { ADO_API_VERSION } from "@boardmate/shared";
import { AdoUnavailableError } from "../../workitem/parent-context";
import type { SearchFilters, SearchHit } from "./search-types";
import { adoFetch } from "../../ado-fetch";

/** The Search service is not configured/available (404/501/503). */
export class SearchUnavailableError extends Error {
  constructor(readonly status?: number) {
    super(`ADO Search unavailable${status ? ` (${status})` : ""}`);
    this.name = "SearchUnavailableError";
  }
}

/** Search answered 200 but with a response we cannot use (not JSON, no
 * `results` array, or only hits that were dropped by the project/id check).
 * Deliberately NOT a SearchUnavailableError — it is not cached, but gives WIQL for
 * just that call, so an unreadable response never becomes a silent empty list. */
export class SearchResponseError extends Error {
  constructor(reason: string) {
    super(`unusable response from ADO Search: ${reason}`);
    this.name = "SearchResponseError";
  }
}

export interface SearchApiCtx {
  token: string;
  projectId: string;
  searchBaseUrl: string;
  fetchFn: typeof fetch;
  signal?: AbortSignal;
}

const SNIPPET_MAX = 200;
/** This many words are kept in the Search API's broader attempt. */
const BROADENED_WORDS = 2;

/**
 * The free text for the Search API's broader attempt: only the 2 longest words, in
 * original order. undefined if the text already has at most 2 words (same query).
 */
export function broadenedSearchText(text: string): string | undefined {
  const words = text.split(/\s+/).filter((w) => w !== "");
  if (words.length <= BROADENED_WORDS) return undefined;
  const longest = new Set(
    words
      .map((w, i) => ({ w, i }))
      .sort((a, b) => b.w.length - a.w.length || a.i - b.i)
      .slice(0, BROADENED_WORDS)
      .map((x) => x.i),
  );
  return words.filter((_, i) => longest.has(i)).join(" ");
}

/**
 * Calls ADO's Work Item Search REST (`workitemsearchresults`). The exact
 * path/response shapes are not verified against a live ADO Services/Server
 * instance — the same flagged uncertainty as `type-discovery.ts`. The response is
 * therefore parsed defensively: missing fields become empty/null and the code never crashes.
 * An unexpected format throws SearchResponseError (the caller then runs WIQL), while
 * a genuinely empty `results: []` is a valid empty result.
 */
export async function searchViaSearchApi(f: SearchFilters, ctx: SearchApiCtx): Promise<SearchHit[]> {
  const filters: Record<string, string[]> = {};
  if (f.types?.length) filters["System.WorkItemType"] = f.types;
  if (f.states?.length) filters["System.State"] = f.states;
  // No System.AssignedTo facet: assignedTo always forces WIQL (CONTAINS gives
  // partial-name matches, which an exact facet does not) — see WorkItemSearchService.

  // projectId is set by the engine in the URL — never by the model.
  const url = `${ctx.searchBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/search/workitemsearchresults?api-version=${ADO_API_VERSION}`;
  const res = await adoFetch(ctx.fetchFn, url, {
    method: "POST",
    headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ searchText: f.text ?? "", $top: f.top, $skip: 0, filters }),
    signal: ctx.signal,
  });

  if (!res.ok) {
    if (res.status === 404 || res.status === 501 || res.status === 503) {
      throw new SearchUnavailableError(res.status);
    }
    throw new AdoUnavailableError(res.status);
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new SearchResponseError("response is not JSON");
  }
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) throw new SearchResponseError("results missing");

  const hits: SearchHit[] = [];
  for (const r of results) {
    const hit = toHit(r, ctx.projectId);
    if (hit) hits.push(hit);
  }
  // All hits dropped suggests the response shape (e.g. where project.id lives)
  // is not what we think — do not show it as "no hits".
  if (results.length > 0 && hits.length === 0) {
    throw new SearchResponseError(`all ${results.length} hits lacked a valid project/id`);
  }
  return hits;
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function toHit(r: unknown, projectId: string): SearchHit | null {
  if (!isRecord(r)) return null;
  // Re-check: hits outside the calling project are dropped.
  if (!isRecord(r.project) || typeof r.project.id !== "string") return null;
  if (r.project.id.toLowerCase() !== projectId.toLowerCase()) return null;

  const fields = new Map<string, unknown>();
  if (isRecord(r.fields)) {
    for (const [k, v] of Object.entries(r.fields)) fields.set(k.toLowerCase(), v);
  }
  const str = (key: string): string => {
    const v = fields.get(key);
    return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
  };

  const rawId = fields.get("system.id");
  const id =
    typeof rawId === "number" ? rawId : typeof rawId === "string" && rawId.trim() !== "" ? Number(rawId) : NaN;
  if (!Number.isInteger(id) || id <= 0) return null;

  // AssignedTo can be a string or an identity object {displayName}.
  const rawAssigned = fields.get("system.assignedto");
  const assignedTo =
    typeof rawAssigned === "string"
      ? rawAssigned || null
      : isRecord(rawAssigned) && typeof rawAssigned.displayName === "string"
        ? rawAssigned.displayName || null
        : null;

  return {
    id,
    title: str("system.title"),
    type: str("system.workitemtype"),
    state: str("system.state"),
    assignedTo,
    iteration: str("system.iterationpath"),
    snippet: toSnippet(r.hits),
  };
}

function toSnippet(hits: unknown): string {
  if (!Array.isArray(hits) || !isRecord(hits[0])) return "";
  const hl = hits[0].highlights;
  const first = Array.isArray(hl) ? hl.find((h): h is string => typeof h === "string") : undefined;
  if (!first) return "";
  return first
    .replace(/<highlighthit>/gi, "«")
    .replace(/<\/highlighthit>/gi, "»")
    .slice(0, SNIPPET_MAX);
}
