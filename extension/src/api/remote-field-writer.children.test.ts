import { ADO_API_VERSION } from "@boardmate/shared";
import { test, expect, vi } from "vitest";
import { readChildCount } from "./remote-field-writer";

const deps = (fetchFn: unknown) => ({
  adoBaseUrl: "https://ado/coll",
  projectId: "p 1",
  getToken: async () => "secret",
  fetchFn: fetchFn as typeof fetch,
});

const res = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body }) as unknown as Response;

test("counts the children (Hierarchy-Forward) with the user's token and without redirect", async () => {
  const fetchFn = vi.fn(async () =>
    res(200, {
      relations: [
        { rel: "System.LinkTypes.Hierarchy-Forward", url: "https://ado/coll/_apis/wit/workItems/5" },
        { rel: "System.LinkTypes.Hierarchy-Forward", url: "https://ado/coll/_apis/wit/workItems/6" },
        { rel: "System.LinkTypes.Hierarchy-Reverse", url: "https://ado/coll/_apis/wit/workItems/1" },
        { rel: "System.LinkTypes.Related", url: "https://ado/coll/_apis/wit/workItems/9" },
      ],
    }),
  );
  expect(await readChildCount(3, deps(fetchFn))).toBe(2);
  expect(fetchFn).toHaveBeenCalledWith(`https://ado/coll/p%201/_apis/wit/workitems/3?$expand=relations&api-version=${ADO_API_VERSION}`, {
    headers: { Authorization: "Bearer secret" },
    redirect: "error",
  });
});

test("no relations give 0; errors, unreadable response and network error give null", async () => {
  expect(await readChildCount(3, deps(async () => res(200, {})))).toBe(0);
  expect(await readChildCount(3, deps(async () => res(403, {})))).toBeNull();
  expect(await readChildCount(3, deps(async () => ({ ok: true, status: 200, json: async () => { throw new Error("x"); } })))).toBeNull();
  expect(
    await readChildCount(
      3,
      deps(async () => {
        throw new Error("network");
      }),
    ),
  ).toBeNull();
});

test("the ID is URL-encoded in the work item's address (defense in depth)", async () => {
  const fetchFn = vi.fn(async () => res(200, {}));
  await readChildCount("3/../9?x" as unknown as number, deps(fetchFn));
  expect(String((fetchFn.mock.calls[0] as unknown[])[0])).toContain("/_apis/wit/workitems/3%2F..%2F9%3Fx?$expand");
});
