import { describe, expect, it } from "vitest";
import type { AdoUrls } from "@boardmate/shared/src/ai/engine/auth/ado-urls";
import { allOk, checkEnvironment, type EnvironmentReport } from "./environment-check";

const URLS: AdoUrls = {
  ado: "https://dev.azure.com/acme",
  search: "https://almsearch.dev.azure.com/acme",
  identity: "https://vssps.dev.azure.com/acme",
  extmgmt: "https://extmgmt.dev.azure.com/acme",
  analytics: "https://analytics.dev.azure.com/acme",
};

type Answer = number | Error;
function fake(answers: { reach?: Answer; search?: Answer; analytics?: Answer }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const key = url.includes("/_apis/projects") ? "reach" : url.includes("/_apis/search/") ? "search" : "analytics";
    const a = answers[key] ?? 200;
    if (a instanceof Error) throw a;
    return new Response("{}", { status: a });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}
const run = (answers: Parameters<typeof fake>[0], urls: AdoUrls | null = URLS) => {
  const f = fake(answers);
  return { ...f, report: checkEnvironment({ urls, getToken: async () => "tok", fetchFn: f.fetchFn }) };
};

describe("checkEnvironment", () => {
  it("reports each feature on its own", async () => {
    const { report } = run({ search: 404 });
    expect(await report).toEqual({ reach: { state: "ok" }, search: { state: "missing" }, analytics: { state: "ok" } });
  });

  it("treats Search 501 and 503 as missing, 403 as not allowed, other codes as unknown status", async () => {
    expect((await run({ search: 501 }).report).search.state).toBe("missing");
    expect((await run({ search: 503 }).report).search.state).toBe("missing");
    expect((await run({ search: 403 }).report).search).toEqual({ state: "unknown", reason: "notAllowed" });
    expect((await run({ search: 500 }).report).search).toEqual({ state: "unknown", reason: "status", status: 500 });
  });

  it("treats Analytics 404/501 as missing and 410 as an unsupported version", async () => {
    expect((await run({ analytics: 404 }).report).analytics).toEqual({ state: "missing" });
    expect((await run({ analytics: 501 }).report).analytics).toEqual({ state: "missing" });
    expect((await run({ analytics: 410 }).report).analytics).toEqual({ state: "missing", reason: "unsupportedVersion" });
  });

  it("never calls Analytics 403 missing", async () => {
    expect((await run({ analytics: 403 }).report).analytics).toEqual({ state: "unknown", reason: "notAllowed" });
    expect((await run({ analytics: 401 }).report).analytics).toEqual({ state: "unknown", reason: "notAllowed" });
  });

  it("marks a network failure on search as unknown network", async () => {
    expect((await run({ search: new TypeError("x") }).report).search).toEqual({ state: "unknown", reason: "network" });
  });

  it("skips Search and Analytics when the collection is unreachable", async () => {
    const { report, calls } = run({ reach: new TypeError("Failed to fetch") });
    expect(await report).toEqual({
      reach: { state: "unknown", reason: "network" },
      search: { state: "unknown", reason: "notChecked" },
      analytics: { state: "unknown", reason: "notChecked" },
    });
    expect(calls).toHaveLength(1);
  });

  it("skips Search and Analytics on a 401 from the collection", async () => {
    const { report, calls } = run({ reach: 401 });
    const r = await report;
    expect(r.reach).toEqual({ state: "unknown", reason: "notAllowed" });
    expect(r.search.reason).toBe("notChecked");
    expect(calls).toHaveLength(1);
  });

  it("makes no request without addresses", async () => {
    const { report, calls } = run({}, null);
    const r = await report;
    expect([r.reach, r.search, r.analytics].every((x) => x.state === "unknown" && x.reason === "notChecked")).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("never throws when the token cannot be fetched", async () => {
    const f = fake({});
    const r = await checkEnvironment({ urls: URLS, getToken: async () => { throw new Error("no token"); }, fetchFn: f.fetchFn });
    expect(r.reach).toEqual({ state: "unknown", reason: "network" });
    expect(f.calls).toHaveLength(0);
  });

  it("sends the token with redirect error, only to the given addresses", async () => {
    const { report, calls } = run({});
    await report;
    expect(calls).toHaveLength(3);
    const hosts = new Set([URLS.ado, URLS.search, URLS.analytics]);
    for (const c of calls) {
      expect(c.init?.redirect).toBe("error");
      expect([...hosts].some((h) => c.url.startsWith(`${h}/`))).toBe(true);
      expect((c.init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    }
    const search = calls.find((c) => c.url.includes("/_apis/search/"))!;
    expect(search.init?.method).toBe("POST");
    expect(JSON.parse(search.init?.body as string)).toEqual({ searchText: "boardmate", $top: 1 });
    expect(calls.some((c) => c.url === `${URLS.analytics}/_odata/v4.0-preview/$metadata`)).toBe(true);
    expect(calls.some((c) => c.url === `${URLS.ado}/_apis/projects?$top=1&api-version=7.0`)).toBe(true);
  });
});

describe("allOk", () => {
  const ok = { state: "ok" } as const;
  const base: EnvironmentReport = { reach: ok, search: ok, analytics: ok };
  it("is true only when all three are ok", () => {
    expect(allOk(base)).toBe(true);
    expect(allOk({ ...base, search: { state: "missing" } })).toBe(false);
    expect(allOk({ ...base, analytics: { state: "unknown", reason: "notChecked" } })).toBe(false);
    expect(allOk({ ...base, reach: { state: "unknown", reason: "network" } })).toBe(false);
  });
});
