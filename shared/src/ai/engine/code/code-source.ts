import {
  ADO_API_VERSION,
  type CodeDiff,
  type CodeExcerpt,
  type CodeHit,
  type CodeLine,
  type CodeSettings,
  type PrDetail,
  type PrFile,
  type PrSummary,
  type ReviewPill,
} from "@boardmate/shared";
import { adoFetch } from "../ado-fetch";
import { adoFailure } from "../chat/tool-common";
import { sweepExpired } from "../workitem/user-cache";
import { scopeKey, type ScopedKey } from "../auth/caller";
import type { OrgIdentity } from "../auth/identity";
import { isBinaryPath, looksBinary, safeCodePath } from "./code-paths";
import { idsInProject } from "../workitem/related-context";
import { lineDiff, MAX_DIFF_SIDE_LINES, unifiedText } from "./line-diff";
import { redactSecrets } from "./redact";

// Code and pull requests for the chat tools.
// All calls are made with the user's token and the project in the URL; every repo, file, hit and
// PR is checked against the project and against the repos the project has chosen before anything is shown.
// Content is masked (redactSecrets) before it leaves the source. Only the repo list is cached.

export interface CodeCtx {
  token: string;
  projectId: string;
  adoBaseUrl: string;
  searchBaseUrl: string;
  fetchFn: typeof fetch;
  userId: string;
  /** The verified org: every cache key begins with its id (scopeKey). */
  org: OrgIdentity;
  settings: CodeSettings;
  /** The chat's signal (stop aborts the calls); without it only the ADO timeout applies. */
  signal?: AbortSignal;
}

export interface CodeRepo {
  id: string;
  name: string;
  /** The default branch without "refs/heads/". */
  branch: string;
}

/** Text for the model; `status` = ADO's status when the error came from there. */
export type Fail = { ok: false; content: string; status?: number };

const CACHE_TTL_MS = 5 * 60_000;
const FILE_DEFAULT_LINES = 120;
const FILE_MAX_LINES = 200;
const FILE_MAX_CHARS = 8000;
const SEARCH_TOP = 8;
const SEARCH_SNIPPETS = 5;
const MAX_QUERY = 200;
const MAX_LISTED_NAMES = 20;
const GROUP_TTL_MS = 10 * 60_000;
const MAX_GROUPS = 200;
const GROUP_BATCH = 50;
const DEFAULT_PRS = 10;
const MAX_PRS = 20;
/** This many PRs are fetched before filtering on repo and reviewer. */
const FETCH_PRS = 100;
const MAX_LINKED = 10;
const MAX_CHANGES = 500;
const MAX_CARD_FILES = 50;
const MAX_MODEL_FILES = 100;
const MAX_WORK_ITEMS = 50;
const DESCRIPTION_CHARS = 2000;
const THREAD_CHARS = 300;
const OPEN_THREADS = 3;
const MAX_CARD_DIFF_LINES = 400;
/** vstfs:///Git/PullRequestId/{project}%2F{repo}%2F{id} in the work item's links. */
const PR_LINK = /^vstfs:\/\/\/Git\/PullRequestId\/([^/%]+)%2F([^/%]+)%2F(\d+)$/i;
const PR_NOT_HERE = "the pull request is not in any of the project's enabled repos";
/** Synthetic status for network errors (not ADO's 503, which for code search means Search is missing). */
const NETWORK_ERROR = 599;
const MAX_LINE_CHARS = 1000;
/** The diff card's cap in characters (stored with the chat and shown in the panel). */
const MAX_CARD_DIFF_CHARS = 60_000;

const NOT_ALLOWED = "the repo is not enabled for the assistant in this project";
const BINARY = "the file is binary and cannot be shown";
const BAD_PATH = "invalid path";
const FILE_MISSING = "the file does not exist in the repo";
const SEARCH_MISSING =
  "Code Search is not installed or configured in Azure DevOps — files and pull requests still work";

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Like adoFailure, but an outage never says that a work item is missing. */
export function codeFailure(status: number, notFound: string): Fail {
  if (status === 404 || status === 400 || status === 401 || status === 403) return { ...(adoFailure(status, notFound) as Fail), status };
  return {
    ok: false,
    status,
    content: `Azure DevOps is not responding right now (status ${status}) — temporary error, ask the user to try again in a moment`,
  };
}

export async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** Lines from file content (CRLF as LF). */
const splitLines = (content: string): string[] => content.replace(/\r\n?/g, "\n").split("\n");

export class CodeSource {
  private readonly now: () => number;
  private readonly repoLists = new Map<ScopedKey, { value: CodeRepo[]; expires: number }>();
  private readonly groups = new Map<ScopedKey, { value: Set<string>; expires: number }>();

  constructor(deps: { now?: () => number }) {
    this.now = deps.now ?? Date.now;
  }

  /** GET with the user's token; a network error becomes a synthetic status (never a throw). */
  async call(ctx: CodeCtx, url: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await adoFetch(ctx.fetchFn, url, {
        ...init,
        headers: { Authorization: `Bearer ${ctx.token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
        signal: ctx.signal,
      });
    } catch {
      // Separate status for network errors: for code search, 503 means Search is missing.
      return new Response(null, { status: NETWORK_ERROR });
    }
  }

  projectApi(ctx: CodeCtx): string {
    return `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis`;
  }

  /** The project's repos (all, regardless of the selection), cached per org, user and project. */
  async listRepos(ctx: CodeCtx): Promise<CodeRepo[] | Fail> {
    const key = scopeKey(ctx, ctx.projectId);
    const now = this.now();
    const hit = this.repoLists.get(key);
    if (hit && hit.expires > now) return hit.value;

    const res = await this.call(ctx, `${this.projectApi(ctx)}/git/repositories?api-version=${ADO_API_VERSION}`);
    if (!res.ok) return codeFailure(res.status, "the project's repos were not found");
    const body = await readJson(res);
    const value: CodeRepo[] = [];
    for (const r of isRecord(body) && Array.isArray(body.value) ? body.value : []) {
      if (!isRecord(r) || typeof r.id !== "string" || typeof r.name !== "string") continue;
      if (typeof r.defaultBranch !== "string" || !r.defaultBranch || r.isDisabled === true) continue;
      // A repo that reports a different project is dropped (fail closed).
      if (isRecord(r.project) && typeof r.project.id === "string" && r.project.id.toLowerCase() !== ctx.projectId.toLowerCase()) continue;
      value.push({ id: r.id, name: r.name, branch: r.defaultBranch.replace(/^refs\/heads\//, "") });
    }
    sweepExpired(this.repoLists, now, (v) => v.expires);
    this.repoLists.set(key, { value, expires: now + CACHE_TTL_MS });
    return value;
  }

  /** The repos the project has chosen for the assistant. */
  async allowedRepos(ctx: CodeCtx): Promise<CodeRepo[] | Fail> {
    const repos = await this.listRepos(ctx);
    if (!Array.isArray(repos) || ctx.settings.repos === "all") return repos;
    const chosen = new Set(ctx.settings.repos.map((id) => id.toLowerCase()));
    return repos.filter((r) => chosen.has(r.id.toLowerCase()));
  }

  /** An allowed repo by name (case-insensitive). */
  async resolveRepo(ctx: CodeCtx, name: string): Promise<CodeRepo | Fail> {
    const all = await this.listRepos(ctx);
    if (!Array.isArray(all)) return all;
    const allowed = await this.allowedRepos(ctx);
    if (!Array.isArray(allowed)) return allowed;
    const wanted = name.trim().toLowerCase();
    const repo = allowed.find((r) => r.name.toLowerCase() === wanted);
    if (repo) return repo;
    if (all.some((r) => r.name.toLowerCase() === wanted)) return { ok: false, content: NOT_ALLOWED };
    const names = allowed.slice(0, MAX_LISTED_NAMES).map((r) => r.name).join(", ");
    return { ok: false, content: `the repo does not exist in the project — allowed repos: ${names}` };
  }

  /** The repo with a given id if it is allowed; otherwise null. */
  async allowedById(ctx: CodeCtx, id: string): Promise<CodeRepo | null | Fail> {
    const allowed = await this.allowedRepos(ctx);
    if (!Array.isArray(allowed)) return allowed;
    return allowed.find((r) => r.id.toLowerCase() === id.toLowerCase()) ?? null;
  }

  fileWebUrl(ctx: CodeCtx, repo: CodeRepo, path: string, branch: string, line?: number): string {
    return (
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_git/${encodeURIComponent(repo.name)}` +
      `?path=${encodeURIComponent(path)}&version=GB${encodeURIComponent(branch)}${line ? `&line=${line}` : ""}`
    );
  }

  /** The file's content on a branch or commit; binary → BINARY. The content is not masked. */
  async readContent(
    ctx: CodeCtx,
    repo: CodeRepo,
    path: string,
    version: { type: "branch" | "commit"; value: string },
  ): Promise<{ ok: true; content: string } | Fail | { ok: false; httpStatus: number }> {
    if (isBinaryPath(path)) return { ok: false, content: BINARY };
    const url =
      `${this.projectApi(ctx)}/git/repositories/${encodeURIComponent(repo.id)}/items?path=${encodeURIComponent(path)}` +
      `&includeContent=true&$format=json&versionDescriptor.version=${encodeURIComponent(version.value)}` +
      `&versionDescriptor.versionType=${version.type}&api-version=${ADO_API_VERSION}`;
    const res = await this.call(ctx, url);
    if (!res.ok) return { ok: false, httpStatus: res.status };
    const body = await readJson(res);
    const content = isRecord(body) && typeof body.content === "string" ? body.content : "";
    if (looksBinary(content)) return { ok: false, content: BINARY };
    return { ok: true, content };
  }

  async getFile(
    ctx: CodeCtx,
    repoName: string,
    rawPath: string,
    startLine?: number,
    endLine?: number,
  ): Promise<{ ok: true; excerpt: CodeExcerpt; text: string } | Fail> {
    const path = safeCodePath(rawPath);
    if (!path) return { ok: false, content: BAD_PATH };
    const repo = await this.resolveRepo(ctx, repoName);
    if ("ok" in repo) return repo;
    const read = await this.readContent(ctx, repo, path, { type: "branch", value: repo.branch });
    if (!read.ok) return "httpStatus" in read ? codeFailure(read.httpStatus, FILE_MISSING) : read;

    const all = splitLines(redactSecrets(read.content));
    const from = Math.min(Math.max(1, Math.floor(startLine ?? 1)), all.length);
    const wantedTo = Math.max(from, Math.floor(endLine ?? from + FILE_DEFAULT_LINES - 1));
    let to = Math.min(wantedTo, from + FILE_MAX_LINES - 1, all.length);
    let truncated = to < Math.min(wantedTo, all.length);
    const lines: CodeLine[] = [];
    let chars = 0;
    for (let n = from; n <= to; n++) {
      const text = all[n - 1].slice(0, MAX_LINE_CHARS);
      if (chars + text.length > FILE_MAX_CHARS) {
        to = n - 1;
        truncated = true;
        break;
      }
      chars += text.length;
      lines.push({ n, text });
    }
    const excerpt: CodeExcerpt = {
      repo: repo.name,
      branch: repo.branch,
      path,
      url: this.fileWebUrl(ctx, repo, path, repo.branch, from),
      from,
      to: Math.max(from, to),
      total: all.length,
      lines,
      truncated,
    };
    const text = JSON.stringify({
      repo: repo.name,
      path,
      lines: `${from}–${excerpt.to} of ${all.length}`,
      truncated,
      content: lines.map((l) => `${l.n}: ${l.text}`).join("\n"),
    });
    return { ok: true, excerpt, text };
  }

  async searchCode(ctx: CodeCtx, rawQuery: string, repoName?: string): Promise<{ ok: true; hits: CodeHit[]; total: number; text: string } | Fail> {
    const query = rawQuery.trim().slice(0, MAX_QUERY);
    if (!query) return { ok: false, content: "specify what to search for (query)" };
    let allowed = await this.allowedRepos(ctx);
    if (!Array.isArray(allowed)) return allowed;
    if (repoName) {
      const one = await this.resolveRepo(ctx, repoName);
      if ("ok" in one) return one;
      allowed = [one];
    }
    const filters = repoName || ctx.settings.repos !== "all" ? { Repository: allowed.map((r) => r.name) } : {};
    const res = await this.call(
      ctx,
      `${ctx.searchBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/search/codesearchresults?api-version=${ADO_API_VERSION}`,
      { method: "POST", body: JSON.stringify({ searchText: query, $top: SEARCH_TOP, $skip: 0, filters }) },
    );
    if (res.status === 404 || res.status === 501 || res.status === 503) return { ok: false, content: SEARCH_MISSING };
    if (!res.ok) return codeFailure(res.status, "no hits");
    const body = await readJson(res);
    const results = isRecord(body) && Array.isArray(body.results) ? body.results : [];
    const total = isRecord(body) && typeof body.count === "number" ? body.count : results.length;

    // Re-check: hits outside the project, in a repo that is not chosen, or with an unsafe path are dropped.
    const found: { repo: CodeRepo; path: string; branch: string; offset?: number }[] = [];
    for (const r of results) {
      if (found.length >= SEARCH_TOP) break;
      if (!isRecord(r) || !isRecord(r.project) || typeof r.project.id !== "string") continue;
      if (r.project.id.toLowerCase() !== ctx.projectId.toLowerCase()) continue;
      if (!isRecord(r.repository) || typeof r.repository.id !== "string") continue;
      const repoId = r.repository.id.toLowerCase();
      const repo = allowed.find((x) => x.id.toLowerCase() === repoId);
      const path = safeCodePath(r.path);
      if (!repo || !path || isBinaryPath(path)) continue;
      const version = Array.isArray(r.versions) && isRecord(r.versions[0]) ? r.versions[0].branchName : undefined;
      const branch = typeof version === "string" && version ? version.replace(/^refs\/heads\//, "") : repo.branch;
      const content = isRecord(r.matches) && Array.isArray(r.matches.content) ? r.matches.content[0] : undefined;
      const offset = isRecord(content) && typeof content.charOffset === "number" ? content.charOffset : undefined;
      found.push({ repo, path, branch, ...(offset !== undefined ? { offset } : {}) });
    }

    const hits = await Promise.all(
      found.map(async (h, i): Promise<CodeHit> => {
        const lines = i < SEARCH_SNIPPETS ? await this.snippet(ctx, h.repo, h.path, h.branch, h.offset) : [];
        const hitLine = lines.find((l) => l.hit)?.n;
        return { repo: h.repo.name, branch: h.branch, path: h.path, url: this.fileWebUrl(ctx, h.repo, h.path, h.branch, hitLine), lines };
      }),
    );
    const text = JSON.stringify({
      total,
      hits: hits.map((h) => ({ repo: h.repo, path: h.path, branch: h.branch, snippet: h.lines.map((l) => `${l.n}: ${l.text}`).join("\n") })),
    });
    return { ok: true, hits, total, text };
  }

  /** The hit line (from the character offset) with one line before and after, masked. Without an offset: the first three lines. */
  private async snippet(ctx: CodeCtx, repo: CodeRepo, path: string, branch: string, offset?: number): Promise<CodeLine[]> {
    const read = await this.readContent(ctx, repo, path, { type: "branch", value: branch });
    if (!read.ok) return [];
    const raw = read.content;
    let hit: number | undefined;
    if (offset !== undefined && offset >= 0 && offset <= raw.length) {
      hit = 1;
      for (let i = raw.indexOf("\n"); i >= 0 && i < offset; i = raw.indexOf("\n", i + 1)) hit++;
    }
    const all = splitLines(redactSecrets(raw));
    const from = hit ? Math.max(1, hit - 1) : 1;
    const to = Math.min(all.length, hit ? hit + 1 : 3);
    const out: CodeLine[] = [];
    for (let n = from; n <= to; n++) out.push(n === hit ? { n, text: all[n - 1].slice(0, 1000), hit: true } : { n, text: all[n - 1].slice(0, 1000) });
    return out;
  }

  // --- Pull requests ------------------------------------------------------

  /** Ids (lowercase) of the user's teams and groups; null on error (not cached). */
  async reviewerGroupIds(ctx: CodeCtx): Promise<Set<string> | null> {
    const now = this.now();
    const key = scopeKey(ctx);
    const hit = this.groups.get(key);
    if (hit && hit.expires > now) return hit.value;
    const me = await this.call(
      ctx,
      `${ctx.adoBaseUrl}/_apis/identities?identityIds=${encodeURIComponent(ctx.userId)}&queryMembership=Expanded&api-version=${ADO_API_VERSION}`,
    );
    if (!me.ok) return null;
    const body = await readJson(me);
    const first = isRecord(body) && Array.isArray(body.value) && isRecord(body.value[0]) ? body.value[0] : null;
    if (!first) return null;
    const descriptors = (Array.isArray(first.memberOf) ? first.memberOf : [])
      .map((d) => (typeof d === "string" ? d : isRecord(d) && typeof d.identityType === "string" && typeof d.identifier === "string" ? `${d.identityType};${d.identifier}` : null))
      .filter((d): d is string => d !== null)
      .slice(0, MAX_GROUPS);
    const ids = new Set<string>();
    for (let i = 0; i < descriptors.length; i += GROUP_BATCH) {
      const batch = descriptors.slice(i, i + GROUP_BATCH).join(",");
      const res = await this.call(ctx, `${ctx.adoBaseUrl}/_apis/identities?descriptors=${encodeURIComponent(batch)}&api-version=${ADO_API_VERSION}`);
      if (!res.ok) return null;
      const list = await readJson(res);
      for (const g of isRecord(list) && Array.isArray(list.value) ? list.value : []) {
        if (isRecord(g) && typeof g.id === "string") ids.add(g.id.toLowerCase());
      }
    }
    sweepExpired(this.groups, now, (v) => v.expires);
    this.groups.set(key, { value: ids, expires: now + GROUP_TTL_MS });
    return ids;
  }

  prWebUrl(ctx: CodeCtx, repoName: string, id: number): string {
    return `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_git/${encodeURIComponent(repoName)}/pullrequest/${id}`;
  }

  /** The PR summary if the PR is in the project and in an allowed repo; otherwise null. */
  private toSummary(ctx: CodeCtx, raw: unknown, allowed: CodeRepo[]): { pr: PrSummary; raw: Record<string, unknown>; repo: CodeRepo } | null {
    if (!isRecord(raw) || typeof raw.pullRequestId !== "number" || !isRecord(raw.repository)) return null;
    const repoRaw = raw.repository;
    const project = isRecord(repoRaw.project) ? repoRaw.project.id : undefined;
    if (typeof project !== "string" || project.toLowerCase() !== ctx.projectId.toLowerCase()) return null;
    const repo = typeof repoRaw.id === "string" ? allowed.find((r) => r.id.toLowerCase() === (repoRaw.id as string).toLowerCase()) : undefined;
    if (!repo) return null;
    const state = raw.status === "completed" || raw.status === "abandoned" ? raw.status : "active";
    const branch = (x: unknown) => (typeof x === "string" ? x.replace(/^refs\/heads\//, "") : "");
    const author = isRecord(raw.createdBy) && typeof raw.createdBy.displayName === "string" ? raw.createdBy.displayName : "";
    const pr: PrSummary = {
      id: raw.pullRequestId,
      title: typeof raw.title === "string" ? raw.title.slice(0, 200) : "",
      state,
      isDraft: raw.isDraft === true,
      repo: repo.name,
      sourceBranch: branch(raw.sourceRefName),
      targetBranch: branch(raw.targetRefName),
      author,
      created: typeof raw.creationDate === "string" ? raw.creationDate : "",
      url: this.prWebUrl(ctx, repo.name, raw.pullRequestId),
    };
    if (state !== "active" && typeof raw.closedDate === "string") pr.closed = raw.closedDate;
    return { pr, raw, repo };
  }

  private async fetchPr(ctx: CodeCtx, id: number, allowed: CodeRepo[]): Promise<{ pr: PrSummary; raw: Record<string, unknown>; repo: CodeRepo } | Fail> {
    const res = await this.call(ctx, `${this.projectApi(ctx)}/git/pullrequests/${id}?api-version=${ADO_API_VERSION}`);
    if (!res.ok) return codeFailure(res.status, "the pull request was not found");
    // Exists but is in another project or a repo that is not chosen: same answer as for unknown repos.
    return this.toSummary(ctx, await readJson(res), allowed) ?? { ok: false, content: PR_NOT_HERE };
  }

  async listPullRequests(
    ctx: CodeCtx,
    args: { scope: "review" | "mine" | "active" | "work-item"; workItemId?: number; status?: "active" | "completed" | "abandoned" | "all"; repo?: string; top?: number },
  ): Promise<{ ok: true; prs: PrSummary[]; total: number; heading: string; notes: string[]; text: string } | Fail> {
    const allowed = await this.allowedRepos(ctx);
    if (!Array.isArray(allowed)) return allowed;
    const top = Math.min(MAX_PRS, Math.max(1, Math.floor(args.top ?? DEFAULT_PRS)));
    const notes: string[] = [];
    let found: PrSummary[];
    let heading: string;

    if (args.scope === "work-item") {
      const id = args.workItemId;
      if (!id) return { ok: false, content: "specify the work item id (workItemId)" };
      heading = `Pull requests for #${id}`;
      const linked = await this.linkedPrIds(ctx, id);
      if (!Array.isArray(linked)) return linked;
      const read = await Promise.all(linked.slice(0, MAX_LINKED).map((prId) => this.fetchPr(ctx, prId, allowed)));
      const failed = read.filter((r) => "ok" in r && "content" in r && r.content !== PR_NOT_HERE).length;
      if (failed > 0) notes.push(`${failed} linked pull requests could not be read`);
      found = read.flatMap((r) => ("pr" in r ? [r.pr] : []));
    } else {
      let repoFilter: CodeRepo | undefined;
      if (args.repo) {
        const r = await this.resolveRepo(ctx, args.repo);
        if ("ok" in r) return r;
        repoFilter = r;
      }
      const status = args.scope === "review" ? "active" : (args.status ?? "active");
      const params = [
        `searchCriteria.status=${status}`,
        ...(args.scope === "mine" ? [`searchCriteria.creatorId=${encodeURIComponent(ctx.userId)}`] : []),
        ...(repoFilter ? [`searchCriteria.repositoryId=${encodeURIComponent(repoFilter.id)}`] : []),
        `$top=${FETCH_PRS}`,
      ].join("&");
      const res = await this.call(ctx, `${this.projectApi(ctx)}/git/pullrequests?${params}&api-version=${ADO_API_VERSION}`);
      if (!res.ok) return codeFailure(res.status, "no pull requests found");
      const body = await readJson(res);
      const fetched = isRecord(body) && Array.isArray(body.value) ? body.value : [];
      if (fetched.length >= FETCH_PRS) notes.push(`only the ${FETCH_PRS} most recent pull requests in the project were searched — there may be more`);
      const rows = fetched.flatMap((raw) => {
        const s = this.toSummary(ctx, raw, allowed);
        return s ? [s] : [];
      });
      if (args.scope === "review") {
        heading = "Waiting for your review";
        const groups = await this.reviewerGroupIds(ctx);
        if (!groups) notes.push("team reviews could not be read — only those where you are a reviewer yourself are shown");
        found = rows.flatMap(({ pr, raw }) => {
          const pill = reviewPill(raw, ctx.userId, groups);
          return pill ? [{ ...pr, pill }] : [];
        });
      } else {
        heading = args.scope === "mine" ? "Your pull requests" : "Active pull requests";
        found = rows.map((r) => r.pr);
      }
    }

    found.sort((a, b) => b.created.localeCompare(a.created));
    const prs = found.slice(0, top);
    const text = JSON.stringify({
      heading,
      total: found.length,
      ...(notes.length ? { note: notes.join(" ") } : {}),
      prs: prs.map((p) => ({ id: p.id, title: p.title, state: p.state, draft: p.isDraft, repo: p.repo, source: p.sourceBranch, target: p.targetBranch, author: p.author, created: p.created, ...(p.pill ? { review: p.pill } : {}) })),
    });
    return { ok: true, prs, total: found.length, heading, notes, text };
  }

  /** PR ids from the work item's links (only PRs in this project). */
  private async linkedPrIds(ctx: CodeCtx, id: number): Promise<number[] | Fail> {
    let inProject: Set<number>;
    try {
      inProject = await idsInProject([id], ctx);
    } catch {
      return codeFailure(503, "");
    }
    if (!inProject.has(id)) return { ok: false, content: "the work item is not in the project" };
    const res = await this.call(ctx, `${this.projectApi(ctx)}/wit/workitems/${id}?$expand=relations&api-version=${ADO_API_VERSION}`);
    if (!res.ok) return codeFailure(res.status, "the work item is not in the project");
    const body = await readJson(res);
    const ids: number[] = [];
    for (const rel of isRecord(body) && Array.isArray(body.relations) ? body.relations : []) {
      if (!isRecord(rel) || rel.rel !== "ArtifactLink" || typeof rel.url !== "string") continue;
      const m = PR_LINK.exec(rel.url);
      if (!m) continue;
      let project: string;
      try {
        project = decodeURIComponent(m[1]);
      } catch {
        continue;
      }
      const prId = Number(m[3]);
      if (project.toLowerCase() === ctx.projectId.toLowerCase() && !ids.includes(prId)) ids.push(prId);
    }
    return ids;
  }

  /** The last iteration's changes: path, change type and original path on rename. */
  private async changes(ctx: CodeCtx, repo: CodeRepo, id: number): Promise<PrFile[] | Fail> {
    const base = `${this.projectApi(ctx)}/git/repositories/${encodeURIComponent(repo.id)}/pullRequests/${id}`;
    const it = await this.call(ctx, `${base}/iterations?api-version=${ADO_API_VERSION}`);
    if (!it.ok) return codeFailure(it.status, PR_NOT_HERE);
    const iterations = await readJson(it);
    const ids = (isRecord(iterations) && Array.isArray(iterations.value) ? iterations.value : [])
      .map((x) => (isRecord(x) && typeof x.id === "number" ? x.id : 0))
      .filter((n) => n > 0);
    if (ids.length === 0) return [];
    const ch = await this.call(ctx, `${base}/iterations/${Math.max(...ids)}/changes?$top=${MAX_CHANGES}&api-version=${ADO_API_VERSION}`);
    if (!ch.ok) return codeFailure(ch.status, PR_NOT_HERE);
    const body = await readJson(ch);
    const files: PrFile[] = [];
    for (const e of isRecord(body) && Array.isArray(body.changeEntries) ? body.changeEntries : []) {
      if (!isRecord(e) || !isRecord(e.item) || e.item.isFolder === true) continue;
      const path = safeCodePath(e.item.path);
      if (!path) continue;
      const type = typeof e.changeType === "string" ? e.changeType.toLowerCase() : "";
      const original = type.includes("rename") ? safeCodePath(e.originalPath ?? e.sourceServerItem) : null;
      const change: PrFile["change"] = type.includes("rename") ? "rename" : type.includes("add") ? "add" : type.includes("delete") ? "delete" : "edit";
      files.push(original ? { path, change, originalPath: original } : { path, change });
    }
    return files;
  }

  async getPullRequest(ctx: CodeCtx, id: number): Promise<{ ok: true; pr: PrDetail; text: string } | Fail> {
    const allowed = await this.allowedRepos(ctx);
    if (!Array.isArray(allowed)) return allowed;
    const found = await this.fetchPr(ctx, id, allowed);
    if ("ok" in found) return found;
    const { pr, raw, repo } = found;
    const base = `${this.projectApi(ctx)}/git/repositories/${encodeURIComponent(repo.id)}/pullRequests/${id}`;
    const [workItemsRes, threadsRes, files] = await Promise.all([
      this.call(ctx, `${base}/workitems?api-version=${ADO_API_VERSION}`),
      this.call(ctx, `${base}/threads?api-version=${ADO_API_VERSION}`),
      this.changes(ctx, repo, id),
    ]);

    const linkedRaw = workItemsRes.ok ? await readJson(workItemsRes) : null;
    const linked = (isRecord(linkedRaw) && Array.isArray(linkedRaw.value) ? linkedRaw.value : [])
      .map((w) => (isRecord(w) ? Number(w.id) : NaN))
      .filter((n) => Number.isSafeInteger(n) && n > 0)
      .slice(0, MAX_WORK_ITEMS);
    let workItems: number[] = [];
    if (linked.length > 0) {
      try {
        const inProject = await idsInProject(linked, ctx);
        workItems = linked.filter((n) => inProject.has(n));
      } catch {
        workItems = [];
      }
    }

    const threadsRaw = threadsRes.ok ? await readJson(threadsRes) : null;
    let open = 0;
    let resolved = 0;
    const openTexts: string[] = [];
    for (const t of isRecord(threadsRaw) && Array.isArray(threadsRaw.value) ? threadsRaw.value : []) {
      if (!isRecord(t) || !Array.isArray(t.comments) || !isRecord(t.comments[0]) || t.comments[0].commentType !== "text") continue;
      if (t.status === "active" || t.status === "pending") {
        open++;
        const content = t.comments[0].content;
        if (typeof content === "string") openTexts.push(redactSecrets(content).slice(0, THREAD_CHARS));
      } else resolved++;
    }

    const reviewers = (Array.isArray(raw.reviewers) ? raw.reviewers : []).slice(0, 30).flatMap((r) =>
      isRecord(r) ? [{ name: typeof r.displayName === "string" ? r.displayName : "", vote: typeof r.vote === "number" ? r.vote : 0, required: r.isRequired === true }] : [],
    );
    const allFiles = Array.isArray(files) ? files : [];
    const detail: PrDetail = { ...pr, reviewers, workItems, threads: { open, resolved }, files: allFiles.slice(0, MAX_CARD_FILES), filesTotal: allFiles.length };
    const description = typeof raw.description === "string" ? redactSecrets(raw.description).slice(0, DESCRIPTION_CHARS) : "";
    const text = JSON.stringify({
      id: pr.id,
      title: pr.title,
      state: pr.state,
      draft: pr.isDraft,
      repo: pr.repo,
      source: pr.sourceBranch,
      target: pr.targetBranch,
      author: pr.author,
      created: pr.created,
      ...(pr.closed ? { closed: pr.closed } : {}),
      reviewers,
      workItems,
      threads: { open, resolved },
      description,
      openThreads: openTexts.slice(-OPEN_THREADS),
      files: allFiles.slice(0, MAX_MODEL_FILES),
      filesTotal: allFiles.length,
      ...(Array.isArray(files) ? {} : { note: "changed files could not be read" }),
    });
    return { ok: true, pr: detail, text };
  }

  async getDiff(ctx: CodeCtx, id: number, rawPath: string, budget: { remaining: number }): Promise<{ ok: true; diff: CodeDiff; text: string } | Fail> {
    const path = safeCodePath(rawPath);
    if (!path) return { ok: false, content: BAD_PATH };
    const allowed = await this.allowedRepos(ctx);
    if (!Array.isArray(allowed)) return allowed;
    const found = await this.fetchPr(ctx, id, allowed);
    if ("ok" in found) return found;
    const { raw, repo } = found;
    const files = await this.changes(ctx, repo, id);
    if (!Array.isArray(files)) return files;
    const file = files.find((f) => f.path === path);
    if (!file) return { ok: false, content: "the file is not changed in the PR" };
    if (isBinaryPath(path)) return { ok: false, content: BINARY };

    const commit = (x: unknown) => (isRecord(x) && typeof x.commitId === "string" ? x.commitId : "");
    const read = async (p: string, version: string, skip: boolean): Promise<string[] | Fail> => {
      if (skip || !version) return [];
      const r = await this.readContent(ctx, repo, p, { type: "commit", value: version });
      if (r.ok) return splitLines(redactSecrets(r.content));
      if ("httpStatus" in r) return r.httpStatus === 404 ? [] : codeFailure(r.httpStatus, "the file was not found");
      return r;
    };
    const [before, after] = await Promise.all([
      read(file.originalPath ?? path, commit(raw.lastMergeTargetCommit), file.change === "add"),
      // The merge commit against the target is exactly the PR's change; without it (conflict), the source branch's tip.
      read(path, commit(raw.lastMergeCommit) || commit(raw.lastMergeSourceCommit), file.change === "delete"),
    ]);
    if (!Array.isArray(before)) return before;
    if (!Array.isArray(after)) return after;
    if (before.length > MAX_DIFF_SIDE_LINES || after.length > MAX_DIFF_SIDE_LINES) return { ok: false, content: "the file is too large to compare here" };

    const { hunks, added, removed } = lineDiff(before, after);
    let room = MAX_CARD_DIFF_LINES;
    let chars = MAX_CARD_DIFF_CHARS;
    let truncated = false;
    const cardHunks = hunks.flatMap((h) => {
      if (room <= 0 || chars <= 0) {
        truncated = true;
        return [];
      }
      const lines = [];
      for (const l of h.lines) {
        const text = l.text.slice(0, MAX_LINE_CHARS);
        if (room <= 0 || chars - text.length < 0) break;
        lines.push({ ...l, text });
        room--;
        chars -= text.length;
      }
      if (lines.length < h.lines.length) truncated = true;
      return lines.length > 0 ? [{ header: h.header, lines }] : [];
    });
    const full = unifiedText(hunks);
    const text = full.slice(0, Math.max(0, budget.remaining));
    budget.remaining = Math.max(0, budget.remaining - text.length);
    const diff: CodeDiff = {
      prId: id,
      repo: repo.name,
      path,
      change: file.change,
      added,
      removed,
      url: `${this.prWebUrl(ctx, repo.name, id)}?_a=files&path=${encodeURIComponent(path)}`,
      hunks: cardHunks,
      truncated,
    };
    if (file.originalPath) diff.originalPath = file.originalPath;
    return { ok: true, diff, text };
  }
}

/** The pill for "waiting for your review" from the user's own vote or one of the user's teams;
 * null = the user is not a reviewer (or is the author). */
function reviewPill(raw: Record<string, unknown>, userId: string, groups: Set<string> | null): ReviewPill | null {
  const me = userId.toLowerCase();
  if (isRecord(raw.createdBy) && typeof raw.createdBy.id === "string" && raw.createdBy.id.toLowerCase() === me) return null;
  const reviewers = (Array.isArray(raw.reviewers) ? raw.reviewers : []).filter(isRecord);
  const mine = reviewers.find((r) => typeof r.id === "string" && r.id.toLowerCase() === me);
  if (mine) {
    const vote = typeof mine.vote === "number" ? mine.vote : 0;
    if (vote >= 5) return "approved-by-you";
    if (vote === -5) return "waiting-on-author";
    if (vote === -10) return "rejected-by-you";
    return "waiting-on-you";
  }
  const viaTeam = groups && reviewers.some((r) => r.isContainer === true && typeof r.id === "string" && groups.has(r.id.toLowerCase()));
  return viaTeam ? "waiting-on-team" : null;
}
