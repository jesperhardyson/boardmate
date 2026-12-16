import { expect, test } from "vitest";
import { readTestCaseContext, type TestCaseContextCtx } from "./test-case-context";

function ctxWith(fetchFn: typeof fetch, signal?: AbortSignal): TestCaseContextCtx {
  return {
    token: "t",
    projectId: "p",
    adoBaseUrl: "https://dev.azure.com/org",
    fetchFn,
    typeFieldRefs: async () => new Set(["Microsoft.VSTS.TCM.Steps"]),
    ...(signal ? { signal } : {}),
  };
}

test("every ADO read refuses redirects and carries a time limit", async () => {
  const seen: RequestInit[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    seen.push(init);
    if (url.includes("/workitems/7?")) return Response.json({ id: 7, rev: 3, fields: { "System.WorkItemType": "Test Case", "System.Title": "T" } });
    if (url.includes("/wiql?")) return Response.json({ workItems: [{ id: 7 }] });
    return Response.json({ value: [] });
  }) as unknown as typeof fetch;
  const r = await readTestCaseContext(7, ctxWith(fetchFn));
  expect(r.kind).toBe("ok");
  expect(seen.length).toBeGreaterThan(1);
  for (const init of seen) {
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  }
});

test("the caller's signal stops a read that hangs", async () => {
  const ac = new AbortController();
  const fetchFn = ((_url: string, init: RequestInit) =>
    new Promise((_, reject) => {
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    })) as unknown as typeof fetch;
  const pending = readTestCaseContext(7, ctxWith(fetchFn, ac.signal));
  ac.abort();
  await expect(pending).rejects.toBeDefined();
});
