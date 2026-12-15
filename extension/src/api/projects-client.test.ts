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
