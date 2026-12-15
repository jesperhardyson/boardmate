import { ADO_API_VERSION } from "@boardmate/shared";
import type { CodeRepo } from "../code/code-source";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { stripFenceMarkers } from "@boardmate/shared/src/ai/fence";
import { adoReadFetch } from "../ado-fetch";
import { redactSecrets } from "../code/redact";
import type { ToolExecContext, ToolResult } from "./tool-common";

// Pull request comment threads and commit search, read-only (vso.code), only in the project's enabled repos (the code
// settings): a PR is fetched by id in the project and its repo checked before its threads are read; commits come from
// Search (commitsearchresults) or, when Search can't answer, from git/commits per enabled repo with the criteria as
// encoded query parameters. All text is untrusted: fence markers stripped, secrets masked, one line, capped.
// Not live-verified: the commit search endpoint and its response shape (parsed defensively; anything else → git).

export const GIT_HISTORY_TOOLS: ToolDefinition[] = [
  {
    name: "get_pull_request_threads",
    description: "A pull request's comment threads: file and line, status, author and the latest comments.",
    parameters: {
      type: "object",
      properties: { id: { type: "integer" }, status: { type: "string", enum: ["active", "resolved", "all"] } },
      required: ["id"],
    },
  },
  {
    name: "search_commits",
    description: "Finds commits in the project's enabled repos by message text, author and date (YYYY-MM-DD). At most 20.",
    parameters: {
      type: "object",
      properties: { text: { type: "string" }, author: { type: "string" }, from: { type: "string" }, to: { type: "string" }, repo: { type: "string" } },
    },
  },
];

export const GIT_HISTORY_TOOL_NAMES: ReadonlySet<string> = new Set(GIT_HISTORY_TOOLS.map((t) => t.name));

const NOT_ON = "code is not turned on for the project";
const RESULT_MAX = 6000;
const THREADS_MAX = 30;
const COMMENTS_PER_THREAD = 3;
const COMMENT_CHARS = 300;
const COMMITS_MAX = 20;
const COMMITS_PER_REPO = 50;
const REPOS_SCANNED = 5;
const TEXT_MAX = 100;
const RESOLVED = new Set(["fixed", "wontfix", "closed", "bydesign"]);

type Failure = ToolResult & { ok: false };
const fail = (content: string): Failure => ({ ok: false, content });
const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const clean = (s: unknown, max: number): string => {
  const t = redactSecrets(stripFenceMarkers(str(s))).replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** A failed ADO read in words (never "not found" for an outage). */
function readFailure(status: number, what: string): Failure {
  if (status === 404) return fail(`${what} was not found in the project`);
  if (status === 401 || status === 403) return fail("no permission to read the project's code");
  return fail(`Azure DevOps is not responding right now (status ${status}) — temporary error, ask the user to try again in a moment`);
}

async function getJson(url: string, ctx: ToolExecContext, init: RequestInit = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    const res = await adoReadFetch(ctx.fetchFn, url, { ...init, headers: { Authorization: `Bearer ${ctx.token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) }, signal: ctx.signal });
    return { status: res.status, body: res.ok ? rec(await res.json().catch(() => null)) : {} };
  } catch {
    return { status: 599, body: {} };
  }
}

const projectApi = (ctx: ToolExecContext) => `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis`;

/** The JSON with the list shrunk until it fits the cap (always valid JSON). */
function fit<T>(build: (items: T[], more: boolean) => unknown, items: T[]): string {
  for (let n = items.length; ; n = Math.floor(n * 0.7)) {
    const out = JSON.stringify(build(items.slice(0, n), n < items.length));
    if (out.length <= RESULT_MAX || n === 0) return out;
  }
}

async function getThreads(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const code = ctx.code;
  if (!code) return fail(NOT_ON);
  const id = typeof args.id === "number" && Number.isSafeInteger(args.id) && args.id > 0 ? args.id : null;
  if (id === null) return fail("invalid id for the pull request");
  const want = args.status === "active" || args.status === "resolved" ? args.status : "all";
  const allowed = await code.source.allowedRepos(code.codeCtx);
  if (!Array.isArray(allowed)) return allowed;
  const prRes = await getJson(`${projectApi(ctx)}/git/pullrequests/${id}?api-version=${ADO_API_VERSION}`, ctx);
  if (prRes.status !== 200) return readFailure(prRes.status, "the pull request");
  const repoRaw = rec(prRes.body.repository);
  const project = str(rec(repoRaw.project).id).toLowerCase();
  const repo = allowed.find((r) => r.id.toLowerCase() === str(repoRaw.id).toLowerCase());
  // Another project's PR, or a repo the project hasn't chosen: the same answer as an unknown PR.
  if (project !== ctx.projectId.toLowerCase() || !repo) return fail("the pull request is not in any of the project's enabled repos");

  const res = await getJson(`${projectApi(ctx)}/git/repositories/${encodeURIComponent(repo.id)}/pullRequests/${id}/threads?api-version=${ADO_API_VERSION}`, ctx);
  if (res.status !== 200) return readFailure(res.status, "the pull request's threads");
  const threads = (Array.isArray(res.body.value) ? res.body.value : []).map(rec).flatMap((t) => {
    if (t.isDeleted === true) return [];
    const comments = (Array.isArray(t.comments) ? t.comments : []).map(rec).filter((c) => c.isDeleted !== true && c.commentType === "text" && str(c.content).trim());
    if (comments.length === 0) return [];
    const status = RESOLVED.has(str(t.status).toLowerCase()) ? "resolved" : "active";
    if (want !== "all" && status !== want) return [];
    const context = rec(t.threadContext);
    const line = rec(context.rightFileStart).line ?? rec(context.leftFileStart).line;
    return [{
      id: typeof t.id === "number" ? t.id : 0,
      status,
      ...(str(context.filePath) ? { file: clean(context.filePath, 300) } : {}),
      ...(typeof line === "number" ? { line } : {}),
      author: clean(rec(comments[0].author).displayName, 100),
      replies: comments.length - 1,
      updated: str(t.lastUpdatedDate).slice(0, 10),
      comments: comments.slice(-COMMENTS_PER_THREAD).map((c) => ({ by: clean(rec(c.author).displayName, 100), text: clean(c.content, COMMENT_CHARS) })),
    }];
  });
  threads.sort((a, b) => (a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : 0));
  const total = threads.length;
  const capped = threads.slice(0, THREADS_MAX);
  return {
    ok: true,
    content: fit((items, more) => ({ pullRequest: id, repo: repo.name, total, threads: items, ...(more || total > capped.length ? { moreAvailable: true } : {}) }), capped),
  };
}

/** "YYYY-MM-DD" (a real date, not in the future), undefined when missing, or an error text. */
function day(raw: unknown, label: string): string | undefined | Failure {
  if (raw === undefined || raw === "") return undefined;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) {
    return fail(`${label} must be a date YYYY-MM-DD`);
  }
  if (new Date(`${raw}T00:00:00Z`).toISOString().slice(0, 10) !== raw) return fail(`${label} must be a real date`);
  if (raw > new Date().toISOString().slice(0, 10)) return fail(`${label} cannot be in the future`);
  return raw;
}

interface CommitHit {
  commit: string;
  repo: string;
  author: string;
  date: string;
  message: string;
}

const isSha = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{40}$/i.test(x);

/** Commit search (the caller's Search address); null when Search can't answer or the answer has an unknown shape. */
async function viaSearch(text: string, repos: readonly CodeRepo[], ctx: ToolExecContext): Promise<CommitHit[] | null> {
  const url = `${ctx.searchBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/search/commitsearchresults?api-version=${ADO_API_VERSION}`;
  const res = await getJson(url, ctx, { method: "POST", body: JSON.stringify({ searchText: text, $top: COMMITS_MAX * 2, filters: { Repository: repos.map((r) => r.name) } }) });
  if (res.status !== 200 || !Array.isArray(res.body.results)) return null;
  const byId = new Map(repos.map((r) => [r.id.toLowerCase(), r]));
  return res.body.results.map(rec).flatMap((r) => {
    const repo = byId.get(str(rec(r.repository).id).toLowerCase());
    if (!repo || !isSha(r.commitId)) return [];
    const author = rec(r.author);
    return [{ commit: r.commitId.toLowerCase(), repo: repo.name, author: clean(author.name, 100), date: str(author.date).slice(0, 10), message: clean(str(r.comment).split("\n")[0], 200) }];
  });
}

async function searchCommits(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const code = ctx.code;
  if (!code) return fail(NOT_ON);
  const text = typeof args.text === "string" ? args.text.replace(/\s+/g, " ").trim() : "";
  const author = typeof args.author === "string" ? args.author.replace(/\s+/g, " ").trim() : "";
  if (text.length > TEXT_MAX || author.length > TEXT_MAX) return fail(`text and author are at most ${TEXT_MAX} characters`);
  const from = day(args.from, "from");
  const to = day(args.to, "to");
  if (typeof from === "object") return from;
  if (typeof to === "object") return to;
  if (from && to && from > to) return fail("from must be before to");
  if (!text && !author && !from && !to) return fail("give text, author or a date range");
  let repos: CodeRepo[];
  if (typeof args.repo === "string" && args.repo.trim()) {
    const one = await code.source.resolveRepo(code.codeCtx, args.repo);
    if ("ok" in one) return one;
    repos = [one];
  } else {
    const all = await code.source.allowedRepos(code.codeCtx);
    if (!Array.isArray(all)) return all;
    repos = all;
  }
  if (repos.length === 0) return fail("the project has no enabled repos");

  const inRange = (h: CommitHit) => (!from || h.date >= from) && (!to || h.date <= to) && (!author || h.author.toLowerCase().includes(author.toLowerCase()));
  let engine: "search" | "git" = "search";
  let hits = text ? await viaSearch(text, repos, ctx) : null;
  const notes: string[] = [];
  if (hits) hits = hits.filter(inRange);
  else {
    engine = "git";
    if (repos.length > REPOS_SCANNED) notes.push(`only the first ${REPOS_SCANNED} repos were searched — name a repo to narrow it`);
    const words = text.toLowerCase().split(" ").filter(Boolean);
    const criteria = [
      `searchCriteria.$top=${COMMITS_PER_REPO}`,
      ...(author ? [`searchCriteria.author=${encodeURIComponent(author)}`] : []),
      ...(from ? [`searchCriteria.fromDate=${from}`] : []),
      ...(to ? [`searchCriteria.toDate=${to}T23:59:59Z`] : []),
    ].join("&");
    const lists = await Promise.all(
      repos.slice(0, REPOS_SCANNED).map(async (repo) => {
        const res = await getJson(`${projectApi(ctx)}/git/repositories/${encodeURIComponent(repo.id)}/commits?${criteria}&api-version=${ADO_API_VERSION}`, ctx);
        if (res.status !== 200) return res.status;
        return (Array.isArray(res.body.value) ? res.body.value : []).map(rec).flatMap((c): CommitHit[] => {
          if (!isSha(c.commitId)) return [];
          const a = rec(c.author);
          const message = clean(str(c.comment).split("\n")[0], 200);
          if (words.some((w) => !str(c.comment).toLowerCase().includes(w))) return [];
          return [{ commit: c.commitId.toLowerCase(), repo: repo.name, author: clean(a.name, 100), date: str(a.date).slice(0, 10), message }];
        });
      }),
    );
    const failed = lists.filter((l): l is number => typeof l === "number");
    if (failed.length === lists.length) return readFailure(failed[0], "the repos' commits");
    if (failed.length > 0) notes.push(`${failed.length} repo(s) could not be read`);
    hits = lists.flatMap((l) => (typeof l === "number" ? [] : l));
  }
  hits.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const total = hits.length;
  return {
    ok: true,
    content: fit((items, more) => ({ engine, commits: items, ...(more || total > COMMITS_MAX ? { moreAvailable: true } : {}), ...(notes.length ? { note: notes.join("; ") } : {}) }), hits.slice(0, COMMITS_MAX)),
  };
}

export function executeGitHistoryTool(name: string, args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  if (name === "get_pull_request_threads") return getThreads(args, ctx);
  if (name === "search_commits") return searchCommits(args, ctx);
  return Promise.resolve(fail("unknown tool"));
}
