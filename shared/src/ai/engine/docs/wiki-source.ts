import { base64UrlToUtf8, utf8ToBase64Url } from "@boardmate/shared/src/ai/bytes";
import { ADO_API_VERSION, type FoundWiki } from "@boardmate/shared";
import { adoFetch, adoReadFetch } from "../ado-fetch";
import { adoFailure, type ToolExecContext, type ToolResult } from "../chat/tool-common";
import { sweepExpired } from "../workitem/user-cache";
import { scopeKey, type ScopedKey } from "../auth/caller";
import {
  DOC_CONTENT_CAP,
  DOC_SNIPPET_CAP,
  type DocHit,
  type DocRead,
  type DocSearchOutcome,
} from "./doc-types";
import type { WikiUrlTarget } from "./wiki-url";
import {
  orderCandidates,
  queryTerms,
  rankByContent,
  SCAN_BUDGET_MS,
  SCAN_CONCURRENCY,
  SCAN_MAX_BYTES,
  SCAN_PAGE_CAP,
  scanContents,
} from "./content-scan";
import { mapLimit, readJsonCapped, TOO_LARGE } from "./repo-source";

// Wiki source: project wiki and code wikis. Search via ADO Search
// (`wikisearchresults`), with the fallback (the page tree plus the content of a
// selection of pages, content-scan.ts) when Search is missing or returns no hits.
// No page content is stored; only the wiki list and the page tree paths are
// cached, per org, user and project, for at most 5 minutes. Exact response shapes and
// wiki URLs are not verified against Server 2022, so responses are parsed
// defensively.

const CACHE_TTL_MS = 5 * 60_000;
const TREE_PAGE_CAP = 2000;
const OVERVIEW_WIKI_CAP = 20;
const OVERVIEW_CONCURRENCY = 3;
const REF_PREFIX = "wiki:";
const REF_DECODED_MAX = 2000;
const REF_ENCODED_MAX = 4 * REF_DECODED_MAX; // base64url of 2,000 UTF-8 characters fits with margin

const NOT_FOUND = "the wiki or page was not found in the project";

interface Wiki {
  id: string;
  name: string;
  type: string;
  repositoryId?: string;
  mappedPath?: string;
}

interface Cached<V> {
  value: V;
  expires: number;
}

/** Ref for a wiki page: "wiki:" + base64url(JSON [wikiId, path]). */
export function wikiRef(wikiId: string, path: string): string {
  return REF_PREFIX + utf8ToBase64Url(JSON.stringify([wikiId, path]));
}

/** Strict parsing: exactly two strings, the path starts with "/" and has no
 * ".." segments, and the decoded length is capped. Anything else is null. */
export function parseWikiRef(ref: string): { wikiId: string; path: string } | null {
  if (typeof ref !== "string" || !ref.startsWith(REF_PREFIX)) return null;
  const body = ref.slice(REF_PREFIX.length);
  if (!body || body.length > REF_ENCODED_MAX || !/^[A-Za-z0-9_-]+$/.test(body)) return null;
  const decoded = base64UrlToUtf8(body);
  if (decoded.length > REF_DECODED_MAX) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length !== 2) return null;
  const [wikiId, path] = parsed;
  if (typeof wikiId !== "string" || typeof path !== "string" || !wikiId) return null;
  if (!path.startsWith("/") || path.split("/").includes("..")) return null;
  return { wikiId, path };
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/** Plain text: all tags (including ADO's highlight tags) removed, whitespace collapsed. */
function plainText(s: string): string {
  return s
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The path without a trailing ".md" and with a leading "/". Applies to code wikis,
 * where file names are real file names without the hyphen rule (assumption, not verified live). */
function wikiPagePath(raw: string): string {
  const p = raw.replace(/\.md$/i, "");
  return p.startsWith("/") ? p : `/${p}`;
}

function decodeSegment(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Project wiki Git file path → page path: ".md" removed, per segment "-" → " "
 * and then %XX decoded ("%2D" becomes a real "-"). */
export function gitPathToPagePath(raw: string): string {
  return wikiPagePath(raw)
    .split("/")
    .map((seg) => decodeSegment(seg.replace(/-/g, " ")))
    .join("/");
}

/** Page path → project wiki Git file path: per segment "%" → "%25", "-" →
 * "%2D", then " " → "-", and ".md" last. Inverse of gitPathToPagePath. */
export function pagePathToGitPath(path: string): string {
  return (
    path
      .split("/")
      .map((seg) => seg.replace(/%/g, "%25").replace(/-/g, "%2D").replace(/ /g, "-"))
      .join("/") + ".md"
  );
}

function titleOf(path: string, wiki: Wiki): string {
  const last = path.split("/").filter(Boolean).pop();
  return last ?? wiki.name;
}

type Failure = { ok: false; result: ToolResult };

export class WikiSource {
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly scanBudgetMs: number;
  private readonly wikiLists = new Map<ScopedKey, Cached<Wiki[]>>();
  private readonly trees = new Map<ScopedKey, Cached<string[]>>();

  constructor(deps: { fetchFn: typeof fetch; now?: () => number; scanBudgetMs?: number }) {
    this.fetchFn = deps.fetchFn;
    this.now = deps.now ?? Date.now;
    this.scanBudgetMs = deps.scanBudgetMs ?? SCAN_BUDGET_MS;
  }

  async search(query: string, ctx: ToolExecContext, userId: string, limit: number): Promise<DocSearchOutcome> {
    const wikis = await this.listWikis(ctx, userId);
    if (!Array.isArray(wikis)) return wikis;

    const viaSearch = await this.searchApi(query, ctx, wikis, limit);
    if (viaSearch === "unavailable" || viaSearch === "transient") {
      const basic = await this.basicSearch(query, ctx, userId, wikis, limit);
      return basic.ok && viaSearch === "transient" ? { ...basic, transient: true } : basic;
    }
    if (viaSearch.ok && viaSearch.hits.length === 0) {
      // Search returned no hits, e.g. for a new or changed page that is not indexed
      // yet: run the fallback anyway. If it fails, the empty result stands.
      const basic = await this.basicSearch(query, ctx, userId, wikis, limit);
      return basic.ok ? { ...basic, emptySearch: true } : viaSearch;
    }
    return viaSearch;
  }

  async read(ref: string, ctx: ToolExecContext, userId: string): Promise<DocRead | Failure> {
    const parsed = parseWikiRef(ref);
    if (!parsed) return { ok: false, result: adoFailure(404, NOT_FOUND) };
    const wikis = await this.listWikis(ctx, userId);
    if (!Array.isArray(wikis)) return wikis;
    const wiki = wikis.find((w) => w.id.toLowerCase() === parsed.wikiId.toLowerCase());
    if (!wiki) return { ok: false, result: adoFailure(404, NOT_FOUND) };

    const res = await this.call(this.pageUrl(ctx, wiki, parsed.path, true), ctx);
    if (!res.ok) return { ok: false, result: adoFailure(res.status, NOT_FOUND) };
    const body = await readJson(res);
    const raw = isRecord(body) && typeof body.content === "string" ? body.content : "";
    return {
      ok: true,
      title: titleOf(parsed.path, wiki),
      path: parsed.path,
      url: this.sourceUrl(ctx, wiki, parsed.path),
      content: raw.slice(0, DOC_CONTENT_CAP),
      truncated: raw.length > DOC_CONTENT_CAP,
    };
  }

  /**
   * A pasted wiki link (parseWikiUrl's target) → the ref get_doc reads. The wiki must be one of THIS project's wikis
   * (by id or name); a page id is resolved to its path with the project-scoped page API. Anything else is "not found".
   */
  async resolveUrl(target: WikiUrlTarget, ctx: ToolExecContext, userId: string): Promise<{ ok: true; ref: string } | Failure> {
    const wikis = await this.listWikis(ctx, userId);
    if (!Array.isArray(wikis)) return wikis;
    const wanted = target.wiki.toLowerCase();
    const wiki = wikis.find((w) => w.id.toLowerCase() === wanted || w.name.toLowerCase() === wanted);
    if (!wiki) return { ok: false, result: adoFailure(404, NOT_FOUND) };
    if ("pagePath" in target) return { ok: true, ref: wikiRef(wiki.id, target.pagePath) };

    const res = await this.call(`${this.wikiBase(ctx)}/${encodeURIComponent(wiki.id)}/pages/${target.pageId}?api-version=${ADO_API_VERSION}`, ctx);
    if (!res.ok) return { ok: false, result: adoFailure(res.status, NOT_FOUND) };
    const body = await readJson(res);
    const path = isRecord(body) && typeof body.path === "string" ? body.path : "";
    const ref = path ? wikiRef(wiki.id, path) : "";
    // The same strict check as a ref from the model (a leading "/", no "..").
    return ref && parseWikiRef(ref) ? { ok: true, ref } : { ok: false, result: adoFailure(404, NOT_FOUND) };
  }

  /**
   * The project's wiki pages for the template editor's picker: ref, title,
   * path and wiki name, at most TREE_PAGE_CAP in total. A wiki that does not respond
   * is skipped; if the wiki list cannot be read, the result is null.
   */
  async listPages(ctx: ToolExecContext, userId: string): Promise<{ ref: string; title: string; path: string; wiki: string }[] | null> {
    const wikis = await this.listWikis(ctx, userId);
    if (!Array.isArray(wikis)) return null;
    const out: { ref: string; title: string; path: string; wiki: string }[] = [];
    for (const wiki of wikis) {
      if (out.length >= TREE_PAGE_CAP) break;
      const paths = await this.pagePaths(ctx, userId, wiki);
      if (!Array.isArray(paths)) continue;
      for (const path of paths.slice(0, TREE_PAGE_CAP - out.length)) {
        out.push({ ref: wikiRef(wiki.id, path), title: titleOf(path, wiki), path, wiki: wiki.name });
      }
    }
    return out;
  }

  /**
   * "Found in the project" in settings: each wiki's name, type and page count (the same cached
   * lists as search, never content). At most OVERVIEW_WIKI_CAP wikis; a wiki that does not respond gets
   * `pages: null`; if the wiki list cannot be read, the result is null.
   */
  async overview(ctx: ToolExecContext, userId: string): Promise<FoundWiki[] | null> {
    const wikis = await this.listWikis(ctx, userId);
    if (!Array.isArray(wikis)) return null;
    // Page trees are fetched a few at a time (like the repos), not one by one.
    return mapLimit(wikis.slice(0, OVERVIEW_WIKI_CAP), OVERVIEW_CONCURRENCY, async (wiki): Promise<FoundWiki> => {
      const paths = await this.pagePaths(ctx, userId, wiki);
      const code = wiki.type === "codeWiki";
      return {
        name: wiki.name,
        kind: code ? "code" : "project",
        ...(code && wiki.mappedPath ? { path: wiki.mappedPath } : {}),
        pages: Array.isArray(paths) ? paths.length : null,
        ...(Array.isArray(paths) && paths.length >= TREE_PAGE_CAP ? { capped: true } : {}),
      };
    });
  }

  // --- Search API ---------------------------------------------------------

  /** "unavailable" = Search is missing or the response is unusable → fallback.
   * "transient" = network error or 5xx (not 501) → fallback, but marked as temporary. */
  private async searchApi(
    query: string,
    ctx: ToolExecContext,
    wikis: Wiki[],
    limit: number,
  ): Promise<DocSearchOutcome | "unavailable" | "transient"> {
    // Like the work item search, the project is scoped via the URL (projectId, never
    // a name) and the hits' project.id is checked below.
    const url = `${ctx.searchBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/search/wikisearchresults?api-version=${ADO_API_VERSION}`;
    let res: Response;
    try {
      res = await adoFetch(ctx.fetchFn, url, {
        method: "POST",
        headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ searchText: query, $top: Math.min(limit * 3, 50), $skip: 0, filters: {} }),
      });
    } catch {
      return "transient";
    }
    if (!res.ok) {
      if (res.status === 404 || res.status === 501) return "unavailable";
      if (res.status >= 500) return "transient";
      return { ok: false, result: adoFailure(res.status, NOT_FOUND) };
    }
    const body = await readJson(res);
    const results = isRecord(body) ? body.results : undefined;
    if (!Array.isArray(results)) return "unavailable";

    // Over-fetched (3 × limit): if the URL does not scope Search on Server 2022,
    // other projects' hits fill $top, and the post-check drops them.
    const hits: DocHit[] = [];
    for (const r of results) {
      const hit = this.toHit(r, ctx, wikis);
      if (hit) hits.push(hit);
      if (hits.length >= limit) break;
    }
    // There were hits but none were ours: the scoping does not seem to hold, so
    // do not report "no hits"; run the fallback instead.
    if (results.length > 0 && hits.length === 0) return "unavailable";
    return { ok: true, hits, mode: "search" };
  }

  private toHit(r: unknown, ctx: ToolExecContext, wikis: Wiki[]): DocHit | null {
    if (!isRecord(r)) return null;
    // Re-check: hits outside the project or in an unknown wiki are dropped.
    if (!isRecord(r.project) || typeof r.project.id !== "string") return null;
    if (r.project.id.toLowerCase() !== ctx.projectId.toLowerCase()) return null;
    if (!isRecord(r.wiki) || typeof r.wiki.id !== "string") return null;
    const wikiId = r.wiki.id.toLowerCase();
    const wiki = wikis.find((w) => w.id.toLowerCase() === wikiId);
    if (!wiki) return null;
    if (typeof r.path !== "string" || !r.path) return null;

    // Project wiki: r.path is the Git file path ("-" for spaces). Code wiki:
    // real file name, kept as repoPath.
    const isCode = wiki.type === "codeWiki";
    const path = isCode ? wikiPagePath(r.path) : gitPathToPagePath(r.path);
    if (path.split("/").includes("..")) return null;
    const repoPath = isCode ? (r.path.startsWith("/") ? r.path : `/${r.path}`) : undefined;
    return this.makeHit(ctx, wiki, path, toSnippet(r.hits), repoPath);
  }

  // --- Fallback: the page tree and the content ----------------------------

  /** The page tree paths pick the candidates (title matches, overview pages,
   * shallow pages); at most SCAN_PAGE_CAP are read within the time budget and sorted
   * by the search terms' matches in title and content. */
  private async basicSearch(
    query: string,
    ctx: ToolExecContext,
    userId: string,
    wikis: Wiki[],
    limit: number,
  ): Promise<DocSearchOutcome> {
    const trees = await Promise.all(wikis.map((w) => this.pagePaths(ctx, userId, w)));
    const failed = trees.find((t): t is Failure => !Array.isArray(t));
    if (failed) return failed;
    const terms = queryTerms(query);
    if (terms.length === 0) return { ok: true, hits: [], mode: "basic" };

    const pages = wikis.flatMap((wiki, i) => (trees[i] as string[]).map((path) => ({ wiki, path })));
    const candidates = orderCandidates(pages, terms, SCAN_PAGE_CAP);
    const texts = await scanContents(candidates, (c, signal) => this.pageText(ctx, c.item.wiki, c.item.path, signal), {
      concurrency: SCAN_CONCURRENCY,
      budgetMs: this.scanBudgetMs,
    });
    const ranked = rankByContent(
      candidates.map((c, i) => ({ ...c, text: texts[i] ?? "" })),
      terms,
    );
    const hits = ranked.slice(0, limit).map(({ item, snippet }) => this.makeHit(ctx, item.wiki, item.path, snippet));
    return { ok: true, hits, mode: "basic" };
  }

  /** The page content as plain text for scoring, or null (error, too large, aborted). */
  private async pageText(ctx: ToolExecContext, wiki: Wiki, path: string, signal: AbortSignal): Promise<string | null> {
    let res: Response;
    try {
      res = await adoFetch(this.fetchFn, this.pageUrl(ctx, wiki, path, true), {
        headers: { Authorization: `Bearer ${ctx.token}` },
        signal,
      });
    } catch {
      return null;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const body = await readJsonCapped(res, SCAN_MAX_BYTES);
    if (body === TOO_LARGE || !isRecord(body) || typeof body.content !== "string") return null;
    // Only tag-shaped text is removed (as in repo-source), so "a < b … c > d" in the text survives.
    return body.content.replace(/<\/?[a-zA-Z][^>]*>/g, "").replace(/\s+/g, " ").trim();
  }

  /** The wiki's page paths (without content), cached per org, user and project. */
  private async pagePaths(ctx: ToolExecContext, userId: string, wiki: Wiki): Promise<string[] | Failure> {
    const key = scopeKey({ org: ctx.org, userId }, ctx.projectId, wiki.id);
    const now = this.now();
    const hit = this.trees.get(key);
    if (hit && hit.expires > now) return hit.value;

    const url = `${this.wikiBase(ctx)}/${encodeURIComponent(wiki.id)}/pages?recursionLevel=full&api-version=${ADO_API_VERSION}`;
    const res = await this.call(url, ctx);
    if (res.status === 404) return []; // the wiki has no pages
    if (!res.ok) return { ok: false, result: adoFailure(res.status, NOT_FOUND) };

    const paths: string[] = [];
    const stack: unknown[] = [await readJson(res)];
    while (stack.length && paths.length < TREE_PAGE_CAP) {
      const node = stack.shift();
      if (!isRecord(node)) continue;
      if (typeof node.path === "string" && node.path !== "/") paths.push(node.path);
      if (Array.isArray(node.subPages)) stack.push(...node.subPages);
    }
    sweepExpired(this.trees, now, (v) => v.expires);
    this.trees.set(key, { value: paths, expires: now + CACHE_TTL_MS });
    return paths;
  }

  // --- Shared ------------------------------------------------------------

  private async listWikis(ctx: ToolExecContext, userId: string): Promise<Wiki[] | Failure> {
    const key = scopeKey({ org: ctx.org, userId }, ctx.projectId);
    const now = this.now();
    const hit = this.wikiLists.get(key);
    if (hit && hit.expires > now) return hit.value;

    const res = await this.call(`${this.wikiBase(ctx)}?api-version=${ADO_API_VERSION}`, ctx);
    if (!res.ok) return { ok: false, result: adoFailure(res.status, NOT_FOUND) };
    const body = await readJson(res);
    const value: Wiki[] = [];
    for (const w of isRecord(body) && Array.isArray(body.value) ? body.value : []) {
      if (!isRecord(w) || typeof w.id !== "string" || typeof w.name !== "string") continue;
      // A wiki that reports another project is dropped (fail closed).
      if (typeof w.projectId === "string" && w.projectId.toLowerCase() !== ctx.projectId.toLowerCase()) continue;
      value.push({
        id: w.id,
        name: w.name,
        type: typeof w.type === "string" ? w.type : "",
        repositoryId: typeof w.repositoryId === "string" ? w.repositoryId : undefined,
        mappedPath: typeof w.mappedPath === "string" ? w.mappedPath : undefined,
      });
    }
    sweepExpired(this.wikiLists, now, (v) => v.expires);
    this.wikiLists.set(key, { value, expires: now + CACHE_TTL_MS });
    return value;
  }

  private makeHit(ctx: ToolExecContext, wiki: Wiki, path: string, snippet: string, repoPath?: string): DocHit {
    const hit: DocHit = {
      ref: wikiRef(wiki.id, path),
      source: "wiki",
      title: titleOf(path, wiki),
      path,
      snippet: snippet.slice(0, DOC_SNIPPET_CAP),
      url: this.sourceUrl(ctx, wiki, path),
    };
    if (wiki.repositoryId) {
      const root = (wiki.mappedPath ?? "/").replace(/\/+$/, "");
      hit.repoId = wiki.repositoryId;
      hit.repoPath =
        repoPath ?? (wiki.type === "codeWiki" ? `${root}${path}.md` : `${root}${pagePathToGitPath(path)}`);
    }
    return hit;
  }

  private wikiBase(ctx: ToolExecContext): string {
    return `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wiki/wikis`;
  }

  private pageUrl(ctx: ToolExecContext, wiki: Wiki, path: string, withContent: boolean): string {
    return (
      `${this.wikiBase(ctx)}/${encodeURIComponent(wiki.id)}/pages?path=${encodeURIComponent(path)}` +
      `${withContent ? "&includeContent=true" : ""}&api-version=${ADO_API_VERSION}`
    );
  }

  private sourceUrl(ctx: ToolExecContext, wiki: Wiki, path: string): string {
    return `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_wiki/wikis/${encodeURIComponent(wiki.name)}?pagePath=${encodeURIComponent(path)}`;
  }

  /** GET with the user's token. A network error becomes a synthetic 503 so the
   * caller gets ADO's "not responding" text instead of a throw. */
  private async call(url: string, ctx: ToolExecContext): Promise<Response> {
    try {
      return await adoReadFetch(this.fetchFn, url, { headers: { Authorization: `Bearer ${ctx.token}` } });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function toSnippet(hits: unknown): string {
  if (!Array.isArray(hits) || !isRecord(hits[0])) return "";
  const hl = hits[0].highlights;
  const first = Array.isArray(hl) ? hl.find((h): h is string => typeof h === "string") : undefined;
  return first ? plainText(first) : "";
}
