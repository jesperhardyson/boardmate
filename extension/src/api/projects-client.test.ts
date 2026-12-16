import { test, expect, vi } from "vitest";
import { listProjects } from "./projects-client";

test("listProjects gets the project list with the Authorization header", async () => {
  let url = "";
  let auth: string | undefined;
  const fetchFn = vi.fn(async (u: string | URL | Request, init?: RequestInit) => {
    url = String(u);
    auth = (init?.headers as Record<string, string>).Authorization;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        count: 2,
        value: [
          { id: "11111111-1111-1111-1111-111111111111", name: "My Project" },
          { id: "22222222-2222-2222-2222-222222222222", name: "Demo" },
        ],
      }),
    } as unknown as Response;
  });
  const out = await listProjects({
    adoBaseUrl: "https://dev.azure.com/org",
    getToken: async () => "tok",
    fetchFn: fetchFn as unknown as typeof fetch,
  });
  expect(out).toEqual([
    { id: "11111111-1111-1111-1111-111111111111", name: "My Project" },
    { id: "22222222-2222-2222-2222-222222222222", name: "Demo" },
  ]);
  expect(url).toContain("/_apis/projects");
  expect(auth).toBe("Bearer tok");
});

test("listProjects throws an understandable error on a non-OK response", async () => {
  const fetchFn = vi.fn(async () => ({ ok: false, status: 403 }) as unknown as Response);
  await expect(
    listProjects({
      adoBaseUrl: "https://dev.azure.com/org",
      getToken: async () => "tok",
      fetchFn: fetchFn as unknown as typeof fetch,
    }),
  ).rejects.toThrow(/403/);
});

const page = (value: unknown, token?: string) =>
  ({
    ok: true,
    status: 200,
    headers: new Headers(token ? { "x-ms-continuationtoken": token } : {}),
    json: async () => ({ value }),
  }) as unknown as Response;

const deps = (fetchFn: unknown) => ({ adoBaseUrl: "https://dev.azure.com/org", getToken: async () => "tok", fetchFn: fetchFn as typeof fetch });

test("listProjects follows the continuation token beyond one page of 1000", async () => {
  const urls: string[] = [];
  const fetchFn = vi.fn(async (u: string) => {
    urls.push(u);
    if (!u.includes("continuationToken=")) return page([{ id: "a", name: "A" }], "next+1");
    return page([{ id: "b", name: "B" }]);
  });
  expect(await listProjects(deps(fetchFn))).toEqual([
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ]);
  expect(urls[1]).toContain("continuationToken=next%2B1");
  expect(urls[1]).toContain("$top=1000");
});

test("listProjects stops after a fixed number of pages (a token that never ends)", async () => {
  const fetchFn = vi.fn(async () => page([{ id: "a", name: "A" }], "again"));
  await listProjects(deps(fetchFn));
  expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(50);
});

test("listProjects: an unexpected body is an error, and entries without id or name are skipped", async () => {
  await expect(listProjects(deps(async () => page(undefined)))).rejects.toThrow(/project list/);
  await expect(listProjects(deps(async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => null }) as unknown as Response))).rejects.toThrow(/project list/);
  expect(await listProjects(deps(async () => page([{ id: "a", name: "A" }, { id: 3, name: "X" }, null, { id: "b" }])))).toEqual([{ id: "a", name: "A" }]);
});
