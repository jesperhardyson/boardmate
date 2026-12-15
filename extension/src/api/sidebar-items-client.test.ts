import { test, expect, vi } from "vitest";
import { readSidebarItems, readTitle, toSidebarItem } from "./sidebar-items-client";
import { foreignItems } from "../insights/panel-logic";

const item = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  fields: {
    "System.Title": `Item ${id}`,
    "System.WorkItemType": "User Story",
    "System.State": "New",
    "System.IterationPath": "Shop\\Release 1\\Iteration 1",
    "System.TeamProject": "Shop",
    "System.Description": "never kept",
    ...over,
  },
  relations: [
    { rel: "System.LinkTypes.Hierarchy-Reverse", url: "https://dev.azure.com/o/_apis/wit/workItems/47" },
    { rel: "System.LinkTypes.Hierarchy-Forward", url: "https://dev.azure.com/o/_apis/wit/workItems/60" },
    { rel: "System.LinkTypes.Hierarchy-Forward", url: "https://dev.azure.com/o/_apis/wit/workItems/61" },
    { rel: "System.LinkTypes.Related", url: "https://dev.azure.com/o/_apis/wit/workItems/9" },
  ],
});

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

test("toSidebarItem: header fields, the iteration's last segment, the parent and the number of children; nothing else", () => {
  expect(toSidebarItem(item(51))).toEqual({
    id: 51,
    title: "Item 51",
    type: "User Story",
    state: "New",
    iteration: "Iteration 1",
    project: "Shop",
    parentId: 47,
    children: 2,
  });
  expect(toSidebarItem({ id: 3, fields: {} })).toEqual({ id: 3, title: "", type: "", state: "", iteration: "", project: "", children: 0 });
  expect(toSidebarItem(null)).toBeNull();
  expect(toSidebarItem({ id: -1 })).toBeNull();
});

test("readSidebarItems: one org-level read with the user's token and relations, in the order asked for; missing ones are left out", async () => {
  const fetchFn = vi.fn(async () => ok({ value: [item(52), null, item(50)] }));
  const items = await readSidebarItems([50, 51, 52], { adoBaseUrl: "https://dev.azure.com/o", getToken: async () => "tok", fetchFn });
  expect(items.map((x) => x.id)).toEqual([50, 52]);
  const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://dev.azure.com/o/_apis/wit/workitems?ids=50,51,52&$expand=relations&errorPolicy=omit&api-version=7.0");
  expect(init.headers).toEqual({ Authorization: "Bearer tok" });
  expect(init.redirect).toBe("error");
});

test("readSidebarItems: at most 20 ids; an HTTP error throws; no ids → no call", async () => {
  const fetchFn = vi.fn(async () => ok({ value: [] }));
  const deps = { adoBaseUrl: "https://x", getToken: async () => "t", fetchFn };
  await readSidebarItems(Array.from({ length: 30 }, (_, i) => i + 1), deps);
  expect((fetchFn.mock.calls[0] as unknown as [string])[0]).toContain("ids=1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20&");
  expect(await readSidebarItems([], deps)).toEqual([]);
  expect(fetchFn).toHaveBeenCalledTimes(1);
  await expect(readSidebarItems([1], { ...deps, fetchFn: vi.fn(async () => new Response("", { status: 401 })) })).rejects.toThrow("401");
});

test("readTitle: only the title and project fields; any error → empty", async () => {
  const fetchFn = vi.fn(async () => ok({ value: [{ id: 47, fields: { "System.Title": "Order ahead", "System.TeamProject": "Shop" } }] }));
  expect(await readTitle(47, "Shop", { adoBaseUrl: "https://x", getToken: async () => "t", fetchFn })).toBe("Order ahead");
  expect((fetchFn.mock.calls[0] as unknown as [string])[0]).toBe(
    "https://x/_apis/wit/workitems?ids=47&fields=System.Title,System.TeamProject&errorPolicy=omit&api-version=7.0",
  );
  expect(await readTitle(47, "Shop", { adoBaseUrl: "https://x", getToken: async () => "t", fetchFn: vi.fn(async () => { throw new Error("net"); }) })).toBe("");
});

test("readTitle: a parent in another project (or with no project, or an unknown current project) never shows its title", async () => {
  const deps = (project: unknown) => ({
    adoBaseUrl: "https://x",
    getToken: async () => "t",
    fetchFn: vi.fn(async () => ok({ value: [{ id: 47, fields: { "System.Title": "Secret plan", "System.TeamProject": project } }] })),
  });
  expect(await readTitle(47, "Shop", deps("Other"))).toBe("");
  expect(await readTitle(47, "Shop", deps(undefined))).toBe("");
  expect(await readTitle(47, "", deps("Shop"))).toBe("");
  // Compared like ADO: case-insensitive.
  expect(await readTitle(47, "shop", deps("Shop"))).toBe("Secret plan");
});

test("readSidebarItems keeps every work item's project, so the current-project rule can refuse a foreign one", async () => {
  const fetchFn = vi.fn(async () => ok({ value: [item(50), item(51, { "System.TeamProject": "Other" }), item(52, { "System.TeamProject": undefined })] }));
  const items = await readSidebarItems([50, 51, 52], { adoBaseUrl: "https://x", getToken: async () => "t", fetchFn });
  expect(items.map((x) => [x.id, x.project])).toEqual([[50, "Shop"], [51, "Other"], [52, ""]]);
  expect(foreignItems(items, "Shop")).toEqual([51, 52]);
});
