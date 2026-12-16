import { describe, expect, test, vi } from "vitest";
import type { CodeRepo } from "../code/code-source";
import { executeGitHistoryTool } from "./git-history-tools";
import type { ToolExecContext } from "./tool-common";

// search_commits: Search (commitsearchresults) first; when it doesn't answer 200 the tool reads git/commits per repo.

const BASE = "https://dev.azure.com/contoso";
const SEARCH = "https://almsearch.dev.azure.com/contoso";
const PROJECT = "11111111-1111-1111-1111-111111111111";
const REPO: CodeRepo = { id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", name: "app", branch: "main" };
const SHA = "0123456789abcdef0123456789abcdef01234567";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

function ctxWith(searchStatus: number): { ctx: ToolExecContext; fetchFn: ReturnType<typeof vi.fn> } {
  const fetchFn = vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes("/_apis/search/commitsearchresults")) return new Response(null, { status: searchStatus });
    if (u.includes(`/git/repositories/${REPO.id}/commits?`)) {
      return json({ value: [{ commitId: SHA, author: { name: "Ann", date: "2026-12-01T10:00:00Z" }, comment: "Fix login timeout" }] });
    }
    return new Response(null, { status: 404 });
  });
  const ctx = {
    token: "t",
    projectId: PROJECT,
    adoBaseUrl: BASE,
    searchBaseUrl: SEARCH,
    fetchFn: fetchFn as unknown as typeof fetch,
    code: {
      source: { allowedRepos: async () => [REPO], resolveRepo: async () => REPO },
      codeCtx: {},
      budget: { remaining: 10_000 },
      newKey: () => "k",
    },
  } as unknown as ToolExecContext;
  return { ctx, fetchFn };
}

describe("search_commits falls back to git when Search does not answer 200", () => {
  for (const status of [404, 500, 501]) {
    test(`Search ${status} → git/commits`, async () => {
      const { ctx, fetchFn } = ctxWith(status);
      const res = await executeGitHistoryTool("search_commits", { text: "login" }, ctx);
      expect(res.ok).toBe(true);
      const body = JSON.parse(res.content) as { engine: string; commits: { commit: string; repo: string }[] };
      expect(body.engine).toBe("git");
      expect(body.commits).toEqual([expect.objectContaining({ commit: SHA, repo: "app", message: "Fix login timeout" })]);
      const urls = fetchFn.mock.calls.map((c) => String(c[0]));
      expect(urls[0]).toBe(`${SEARCH}/${PROJECT}/_apis/search/commitsearchresults?api-version=7.0`);
      expect(urls.some((u) => u.startsWith(`${BASE}/${PROJECT}/_apis/git/repositories/${REPO.id}/commits?`))).toBe(true);
    });
  }
});
