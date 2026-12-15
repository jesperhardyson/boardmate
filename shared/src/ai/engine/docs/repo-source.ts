import { base64UrlToUtf8, bytesToUtf8, concatBytes, utf8ToBase64Url } from "@boardmate/shared/src/ai/bytes";
import { ADO_API_VERSION, type FoundRepo } from "@boardmate/shared";
import { adoFetch } from "../ado-fetch";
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

// Repo source: markdown files (.md) in the project's Git repos. Search via ADO Code
// Search (`codesearchresults`, `ext:md`), with the fallback (file listing of the repos
// plus the content of a selection of files, content-scan.ts) when Search is missing
// or returns no hits. No file content is stored; only the repo list and the file
// paths are cached, per org, user and project, for at most 5 minutes. Only .md files are
// read, and the engine checks that on every search hit, file listing and read.
// Response shapes and source links are not verified against Server 2022, so
// responses are parsed defensively.

const CACHE_TTL_MS = 5 * 60_000;
const REPO_CAP = 10;
const FILES_PER_REPO_CAP = 1000;
/** This many repos are listed at the same time in the fallback. */
const TREE_CONCURRENCY = 3;
/** A repo's file listing is parsed only if the response is at most this large. */
const TREE_MAX_BYTES = 5 * 1024 * 1024;
const REF_PREFIX = "repo:";
const REF_DECODED_MAX = 2000;
const REF_ENCODED_MAX = 4 * REF_DECODED_MAX; // base64url of 2,000 UTF-8 characters fits with margin

const NOT_FOUND = "the repo or file was not found in the project";

interface Repo {
  id: string;
  name: string;
  /** The default branch without "refs/heads/". */
  branch: string;
}

interface Cached<V> {
  value: V;
  expires: number;
}

/** Ref for a repo file: "repo:" + base64url(JSON [repoId, path]). */
export function repoRef(repoId: string, path: string): string {
  return REF_PREFIX + utf8ToBase64Url(JSON.stringify([repoId, path]));
}

function hasDotDotSegment(path: string): boolean {
  return path.split(/[\\/]/).includes("..");
}

/** Safe markdown path: ends with ".md" (case-insensitive), has no "\0",
 * no ".." segments (with both "/" and "\" as separators) and no %2e%2e-encoded
 * traversal, and is capped in length. Anything else is unsafe. */
function isSafeMdPath(path: unknown): path is string {
  if (typeof path !== "string" || !path || path.length > REF_DECODED_MAX) return false;
  if (!/\.md$/i.test(path) || path.includes("\0")) return false;
  if (path.toLowerCase().includes("%2e%2e") || hasDotDotSegment(path)) return false;
  try {
    if (hasDotDotSegment(decodeURIComponent(path))) return false;
  } catch {
    return false; // invalid %-encoding: fail closed
  }
  return true;
}

/** Strict parsing: exactly two strings, a safe .md path and capped length. Anything else is null. */
export function parseRepoRef(ref: string): { repoId: string; path: string } | null {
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
  const [repoId, path] = parsed;
  if (typeof repoId !== "string" || !repoId || !isSafeMdPath(path)) return null;
  return { repoId, path };
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/** Plain text: only tag-shaped text (`<b>`, `</b>`, ADO's highlight tags) is
 * removed so that a lone "<" in the text survives; whitespace collapsed. */
function plainText(s: string): string {
  return s
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The path with a leading "/" if it is a safe .md path, otherwise null. */
function safePath(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  const p = raw.startsWith("/") ? raw : `/${raw}`;
  return isSafeMdPath(p) ? p : null;
}

function titleOf(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}

type Failure = { ok: false; result: ToolResult };

export class RepoDocsSource {
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly scanBudgetMs: number;
  private readonly repoLists = new Map<ScopedKey, Cached<Repo[]>>();
  private readonly trees = new Map<ScopedKey, Cached<string[]>>();

  constructor(deps: { fetchFn: typeof fetch; now?: () => number; scanBudgetMs?: number }) {
    this.fetchFn = deps.fetchFn;
    this.now = deps.now ?? Date.now;
    this.scanBudgetMs = deps.scanBudgetMs ?? SCAN_BUDGET_MS;
  }

  async search(query: string, ctx: ToolExecContext, userId: string, limit: number): Promise<DocSearchOutcome> {
    const repos = await this.listRepos(ctx, userId);
    if (!Array.isArray(repos)) return repos;

    const viaSearch = await this.searchApi(query, ctx, repos, limit);
    if (viaSearch === "unavailable" || viaSearch === "transient") {
      const basic = await this.basicSearch(query, ctx, userId, repos, limit);
      return basic.ok && viaSearch === "transient" ? { ...basic, transient: true } : basic;
    }
    if (viaSearch.ok && viaSearch.hits.length === 0) {
      // Code search returned no hits (e.g. a lagging index): run the fallback
      // anyway. If it fails, the empty result stands.
      const basic = await this.basicSearch(query, ctx, userId, repos, limit);
      return basic.ok ? { ...basic, emptySearch: true } : viaSearch;
    }
    return viaSearch;
  }

  async read(ref: string, ctx: ToolExecContext, userId: string): Promise<DocRead | Failure> {
    const parsed = parseRepoRef(ref);
    if (!parsed) return { ok: false, result: adoFailure(404, NOT_FOUND) };
    const repos = await this.listRepos(ctx, userId);
    if (!Array.isArray(repos)) return repos;
    const repo = repos.find((r) => r.id.toLowerCase() === parsed.repoId.toLowerCase());
    if (!repo) return { ok: false, result: adoFailure(404, NOT_FOUND) };
    // The path is validated again here, not only in parseRepoRef.
    const path = safePath(parsed.path);
    if (!path) return { ok: false, result: adoFailure(404, NOT_FOUND) };

    const res = await this.call(this.fileUrl(ctx, repo, path), ctx);
    if (!res.ok) return { ok: false, result: adoFailure(res.status, NOT_FOUND) };
    const body = await readJson(res);
    const raw = isRecord(body) && typeof body.content === "string" ? body.content : "";
    return {
      ok: true,
      title: titleOf(path),
      path,
      url: this.sourceUrl(ctx, repo, path),
      content: raw.slice(0, DOC_CONTENT_CAP),
      truncated: raw.length > DOC_CONTENT_CAP,
    };
  }

  // --- Search API ---------------------------------------------------------

  /** "unavailable" = Search is missing or the response is unusable → fallback.
   * "transient" = network error or 5xx (not 501) → fallback, but marked as temporary. */
  private async searchApi(
    query: string,
    ctx: ToolExecContext,
    repos: Repo[],
    limit: number,
  ): Promise<DocSearchOutcome | "unavailable" | "transient"> {
    // Like the wiki search, the project is scoped via the URL (projectId, never a
    // name, and no filters.Project) and the hits' project.id and
    // repository.id are checked below.
    const url = `${ctx.searchBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/search/codesearchresults?api-version=${ADO_API_VERSION}`;
    let res: Response;
    try {
      res = await adoFetch(ctx.fetchFn, url, {
        method: "POST",
        headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ searchText: `${query} ext:md`, $top: Math.min(limit * 3, 50), $skip: 0, filters: {} }),
      });
    } catch {
      return "transient";
    }
    if (!res.ok) {
      // 400: Server 2022 may reject the `ext:md` syntax; then the fallback beats an error.
      if (res.status === 400 || res.status === 404 || res.status === 501) return "unavailable";
      if (res.status >= 500) return "transient";
      return { ok: false, result: adoFailure(res.status, NOT_FOUND) };
    }
    const body = await readJson(res);
    const results = isRecord(body) ? body.results : undefined;
    if (!Array.isArray(results)) return "unavailable";

    // Over-fetched (3 × limit): if the URL does not scope Search on Server 2022,
    // other projects' hits fill $top, and the post-check drops them.
    const hits: DocHit[] = [];
    const seen = new Set<string>();
    for (const r of results) {
      const hit = this.toHit(r, ctx, repos);
      if (hit && !seen.has(hit.ref)) {
        seen.add(hit.ref);
        hits.push(hit);
      }
      if (hits.length >= limit) break;
    }
    // There were hits but none were ours: the scoping does not seem to hold, so
    // do not report "no hits"; run the fallback instead.
    if (results.length > 0 && hits.length === 0) return "unavailable";
    return { ok: true, hits, mode: "search" };
  }

  private toHit(r: unknown, ctx: ToolExecContext, repos: Repo[]): DocHit | null {
    if (!isRecord(r)) return null;
    // Re-check: hits outside the project or in an unknown repo are dropped.
    if (!isRecord(r.project) || typeof r.project.id !== "string") return null;
    if (r.project.id.toLowerCase() !== ctx.projectId.toLowerCase()) return null;
    if (!isRecord(r.repository) || typeof r.repository.id !== "string") return null;
    const repoId = r.repository.id.toLowerCase();
    const repo = repos.find((x) => x.id.toLowerCase() === repoId);
    if (!repo) return null;
    const path = safePath(r.path);
    if (!path) return null;
    return this.makeHit(ctx, repo, path, toSnippet(r.hits));
  }

  // --- Fallback: file listing ---------------------------------------------

  /**
   * "Found in the project" in settings: the number of .md files per repo (the same cached file listing as
   * the fallback search, never content). At most REPO_CAP repos are counted; the rest are given as `more`. A repo
   * that does not respond or is too large gets `mdFiles: null`; if the repo list cannot be read, the result is null.
   */
  async overview(ctx: ToolExecContext, userId: string): Promise<{ repos: FoundRepo[]; more: number } | null> {
    const repos = await this.listRepos(ctx, userId);
    if (!Array.isArray(repos)) return null;
    const capped = repos.slice(0, REPO_CAP);
    const trees = await mapLimit(capped, TREE_CONCURRENCY, (r) => this.filePaths(ctx, userId, r));
    return {
      repos: capped.map((r, i) => {
        const tree = trees[i];
        if (!Array.isArray(tree)) return { name: r.name, mdFiles: null };
        return { name: r.name, mdFiles: tree.length, ...(tree.length >= FILES_PER_REPO_CAP ? { capped: true } : {}) };
      }),
      more: repos.length - capped.length,
    };
  }

  private async basicSearch(
    query: string,
    ctx: ToolExecContext,
    userId: string,
    repos: Repo[],
    limit: number,
  ): Promise<DocSearchOutcome> {
    const capped = repos.slice(0, REPO_CAP);
    const trees = await mapLimit(capped, TREE_CONCURRENCY, (r) => this.filePaths(ctx, userId, r));
    const failed = trees.find((t): t is Failure => !Array.isArray(t) && t !== TOO_LARGE);
    if (failed) return failed;
    const notes = capped
      .filter((_, i) => trees[i] === TOO_LARGE)
      .map((r) => `repo "${r.name.slice(0, 100)}" is too large for basic search`);

    const withNotes = notes.length > 0 ? { notes } : {};
    const terms = queryTerms(query);
    if (terms.length === 0) return { ok: true, hits: [], mode: "basic", ...withNotes };

    // Candidates: match in file name/path, README.md, docs/, shallow files; at most
    // SCAN_PAGE_CAP are read within the time budget and sorted by content.
    const files = capped.flatMap((repo, i) => {
      const tree = trees[i];
      return Array.isArray(tree) ? tree.map((path) => ({ repo, path })) : [];
    });
    const candidates = orderCandidates(files, terms, SCAN_PAGE_CAP, (path) => (/^\/docs\//i.test(path) ? 1 : 0));
    const texts = await scanContents(candidates, (c, signal) => this.fileText(ctx, c.item.repo, c.item.path, signal), {
      concurrency: SCAN_CONCURRENCY,
      budgetMs: this.scanBudgetMs,
    });
    const ranked = rankByContent(
      candidates.map((c, i) => ({ ...c, text: texts[i] ?? "" })),
      terms,
    );
    const hits = ranked.slice(0, limit).map(({ item, snippet }) => this.makeHit(ctx, item.repo, item.path, snippet));
    return { ok: true, hits, mode: "basic", ...withNotes };
  }

  /** The file content as plain text for scoring, or null (error, too large, aborted). */
  private async fileText(ctx: ToolExecContext, repo: Repo, path: string, signal: AbortSignal): Promise<string | null> {
    let res: Response;
    try {
      res = await adoFetch(this.fetchFn, this.fileUrl(ctx, repo, path), {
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
    return plainText(body.content);
  }

  /** The repo's .md paths (without content), cached per org, user and project.
   * TOO_LARGE if the listing is over 5 MB; it is then never parsed. */
  private async filePaths(
    ctx: ToolExecContext,
    userId: string,
    repo: Repo,
  ): Promise<string[] | Failure | typeof TOO_LARGE> {
    const key = scopeKey({ org: ctx.org, userId }, ctx.projectId, repo.id);
    const now = this.now();
    const hit = this.trees.get(key);
    if (hit && hit.expires > now) return hit.value;

    const url =
      `${this.repoBase(ctx)}/${encodeURIComponent(repo.id)}/items?recursionLevel=Full` +
      `&versionDescriptor.version=${encodeURIComponent(repo.branch)}&versionDescriptor.versionType=branch` +
      `&api-version=${ADO_API_VERSION}`;
    const res = await this.call(url, ctx);
    if (res.status === 404) return []; // the repo has no content
    if (!res.ok) return { ok: false, result: adoFailure(res.status, NOT_FOUND) };

    const body = await readJsonCapped(res, TREE_MAX_BYTES);
    if (body === TOO_LARGE) return TOO_LARGE;
    const value = isRecord(body) && Array.isArray(body.value) ? body.value : [];
    const paths: string[] = [];
    for (const item of value) {
      if (paths.length >= FILES_PER_REPO_CAP) break;
      if (!isRecord(item) || item.isFolder === true) continue;
      const path = safePath(item.path);
      if (path) paths.push(path);
    }
    sweepExpired(this.trees, now, (v) => v.expires);
    this.trees.set(key, { value: paths, expires: now + CACHE_TTL_MS });
    return paths;
  }

  // --- Shared ------------------------------------------------------------

  private async listRepos(ctx: ToolExecContext, userId: string): Promise<Repo[] | Failure> {
    const key = scopeKey({ org: ctx.org, userId }, ctx.projectId);
    const now = this.now();
    const hit = this.repoLists.get(key);
    if (hit && hit.expires > now) return hit.value;

    const res = await this.call(`${this.repoBase(ctx)}?api-version=${ADO_API_VERSION}`, ctx);
    if (!res.ok) return { ok: false, result: adoFailure(res.status, NOT_FOUND) };
    const body = await readJson(res);
    const value: Repo[] = [];
    for (const r of isRecord(body) && Array.isArray(body.value) ? body.value : []) {
      if (!isRecord(r) || typeof r.id !== "string" || typeof r.name !== "string") continue;
      if (typeof r.defaultBranch !== "string" || !r.defaultBranch || r.isDisabled === true) continue;
      // A repo that reports another project is dropped (fail closed).
      if (isRecord(r.project) && typeof r.project.id === "string") {
        if (r.project.id.toLowerCase() !== ctx.projectId.toLowerCase()) continue;
      }
      value.push({ id: r.id, name: r.name, branch: r.defaultBranch.replace(/^refs\/heads\//, "") });
    }
    sweepExpired(this.repoLists, now, (v) => v.expires);
    this.repoLists.set(key, { value, expires: now + CACHE_TTL_MS });
    return value;
  }

  private makeHit(ctx: ToolExecContext, repo: Repo, path: string, snippet: string): DocHit {
    return {
      ref: repoRef(repo.id, path),
      source: "repo",
      title: titleOf(path),
      path,
      snippet: snippet.slice(0, DOC_SNIPPET_CAP),
      url: this.sourceUrl(ctx, repo, path),
      repoId: repo.id,
      repoPath: path,
    };
  }

  private repoBase(ctx: ToolExecContext): string {
    return `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/git/repositories`;
  }

  private fileUrl(ctx: ToolExecContext, repo: Repo, path: string): string {
    return (
      `${this.repoBase(ctx)}/${encodeURIComponent(repo.id)}/items?path=${encodeURIComponent(path)}` +
      `&includeContent=true&$format=json&versionDescriptor.version=${encodeURIComponent(repo.branch)}` +
      `&versionDescriptor.versionType=branch&api-version=${ADO_API_VERSION}`
    );
  }

  private sourceUrl(ctx: ToolExecContext, repo: Repo, path: string): string {
    return `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_git/${encodeURIComponent(repo.name)}?path=${encodeURIComponent(path)}`;
  }

  /** GET with the user's token. A network error becomes a synthetic 503 so the
   * caller gets ADO's "not responding" text instead of a throw. */
  private async call(url: string, ctx: ToolExecContext): Promise<Response> {
    try {
      return await adoFetch(this.fetchFn, url, { headers: { Authorization: `Bearer ${ctx.token}` } });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
}

export const TOO_LARGE = Symbol("too large");

/** JSON with a byte cap: Content-Length is checked first, otherwise the stream is
 * counted and reading stops at the cap. Broken JSON gives null. */
export async function readJsonCapped(res: Response, maxBytes: number): Promise<unknown> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    return TOO_LARGE;
  }
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return TOO_LARGE;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  try {
    return JSON.parse(bytesToUtf8(concatBytes(chunks)));
  } catch {
    return null;
  }
}

/** Like Promise.all, but with at most `limit` calls running at once; order is kept. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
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
