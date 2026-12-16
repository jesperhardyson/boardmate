import { describe, expect, test, vi } from "vitest";
import { adoUrlsForCollection } from "../auth/ado-urls";
import type { AdoCaller } from "../auth/caller";
import { CodeSource, type CodeCtx } from "../code/code-source";
import { PromptTemplateReader } from "../settings/prompt-template-reader";
import { IdentitySearch } from "../workitem/identity-search";
import { SearchUnavailableError, searchViaSearchApi } from "./search/search-api";
import { ANALYTICS_UNAVAILABLE, ANALYTICS_UNSUPPORTED_VERSION, executeAnalyticsTool } from "./analytics-tools";
import type { ToolExecContext } from "./tool-common";

// ADO Server: Search, identities, Extension Data and Analytics all live under the collection; Search (extension) and
// Analytics may be missing and then answer 404/501/410. These tests use a collection under a virtual directory.

const BASE = "https://ado.local/tfs/DefaultCollection";
const urls = adoUrlsForCollection(BASE, { allowHttp: false });
const PROJECT = "11111111-1111-1111-1111-111111111111";
const org = { id: "org-1", name: "DefaultCollection" };

const status = (code: number) => new Response(null, { status: code });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

describe("Search missing on Server", () => {
  for (const code of [404, 501]) {
    test(`work item search ${code} is "Search unavailable" under the collection`, async () => {
      const fetchFn = vi.fn(async (_url: string | URL | Request) => status(code));
      await expect(
        searchViaSearchApi({ text: "login", top: 5 }, { token: "t", projectId: PROJECT, searchBaseUrl: urls.search, fetchFn }),
      ).rejects.toBeInstanceOf(SearchUnavailableError);
      expect(fetchFn.mock.calls[0][0]).toBe(`${BASE}/${PROJECT}/_apis/search/workitemsearchresults?api-version=7.0`);
    });

    test(`code search ${code} says Code Search is not installed`, async () => {
      const fetchFn = vi.fn(async (url: string | URL | Request) =>
        String(url).includes("/_apis/search/") ? status(code) : json({ value: [{ id: "r1", name: "app", defaultBranch: "refs/heads/main" }] }),
      );
      const ctx: CodeCtx = {
        token: "t",
        projectId: PROJECT,
        adoBaseUrl: urls.ado,
        searchBaseUrl: urls.search,
        fetchFn: fetchFn as unknown as typeof fetch,
        userId: "u1",
        org,
        settings: { enabled: true, repos: "all", pullRequests: true, files: true, diff: true },
      };
      const res = await new CodeSource({}).searchCode(ctx, "needle");
      expect(res).toMatchObject({ ok: false });
      expect((res as { content: string }).content).toContain("Code Search is not installed");
      expect(fetchFn.mock.calls.map((c) => String(c[0]))).toContain(`${BASE}/${PROJECT}/_apis/search/codesearchresults?api-version=7.0`);
    });
  }
});

describe("Analytics off on Server", () => {
  function ctxFor(code: number): { ctx: ToolExecContext; fetchFn: ReturnType<typeof vi.fn> } {
    const fetchFn = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("/_odata/")) return status(code);
      if (u.includes("/_apis/projects/")) return json({ defaultTeam: { id: "22222222-2222-2222-2222-222222222222", name: "Team" } });
      return status(404);
    });
    const ctx = {
      token: "t",
      projectId: PROJECT,
      org,
      userId: "u1",
      adoBaseUrl: urls.ado,
      searchBaseUrl: urls.search,
      analyticsBaseUrl: urls.analytics,
      fetchFn: fetchFn as unknown as typeof fetch,
    } as unknown as ToolExecContext;
    return { ctx, fetchFn };
  }

  for (const code of [404, 410, 501]) {
    test(`${code} from {base}/{project}/_odata gives the matching Analytics message`, async () => {
      const { ctx, fetchFn } = ctxFor(code);
      const res = await executeAnalyticsTool("get_flow_metrics", {}, ctx);
      expect(res).toEqual({
        ok: false,
        content: code === 410 ? ANALYTICS_UNSUPPORTED_VERSION : ANALYTICS_UNAVAILABLE,
      });
      const odata = fetchFn.mock.calls.map((c) => String(c[0])).filter((u) => u.includes("/_odata/"));
      expect(odata.length).toBeGreaterThan(0);
      for (const u of odata) expect(u.startsWith(`${BASE}/${PROJECT}/_odata/v4.0-preview/`)).toBe(true);
    });
  }
});

describe("identity search and Extension Data on Server", () => {
  const caller: AdoCaller = { token: "t", userId: "u1", org, ado: urls };

  test("identity search reads {base}/_apis/identities and a 404 is unavailable, not an error", async () => {
    const fetchFn = vi.fn(async (_url: string | URL | Request) => status(404));
    const res = await new IdentitySearch({ fetchFn: fetchFn as unknown as typeof fetch }).search("ann", caller);
    expect(res).toBe("unavailable");
    expect(String(fetchFn.mock.calls[0][0])).toMatch(
      /^https:\/\/ado\.local\/tfs\/DefaultCollection\/_apis\/identities\?searchFilter=General&filterValue=ann&/,
    );
  });

  test("Extension Data reads {base}/_apis/ExtensionManagement/InstalledExtensions/...; 404 gives no templates", async () => {
    const fetchFn = vi.fn(async (_url: string | URL | Request) => status(404));
    const reader = new PromptTemplateReader({ fetchFn: fetchFn as unknown as typeof fetch, publisherId: "pub", extensionId: "boardmate" });
    expect(await reader.listResolvedTemplates(PROJECT, caller)).toEqual({ org: [], project: [] });
    const first = String(fetchFn.mock.calls[0][0]);
    expect(first.startsWith(`${BASE}/_apis/ExtensionManagement/InstalledExtensions/pub/boardmate/Data/Scopes/Default/Current/Collections/`)).toBe(true);
  });
});
