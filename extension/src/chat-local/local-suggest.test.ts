// @vitest-environment node
import { describe, expect, test } from "vitest";
import { SuggestionsFailed } from "@boardmate/shared/src/ai/engine/chat/suggest";
import { localSuggestions, type LocalSuggestDeps } from "./local-suggest";
import { adoUrlsFor } from "@boardmate/shared/src/ai/engine/auth/ado-urls";

const fields = (id: number, project: string) => ({
  "System.Title": `Item ${id}`,
  "System.WorkItemType": "Bug",
  "System.State": "New",
  "System.TeamProject": project,
  "System.AssignedTo": { displayName: "Ann Lind", uniqueName: "ann@example.com", id: "a1" },
});

/** Azure DevOps: Search is off (404, so WIQL), the search finds #7 in Proj, #5 is in Other, and identity search gives `identity`. */
function ado(identity: () => Response = () => Response.json({ value: [] })) {
  const calls: string[] = [];
  const fetchFn = (async (u: string) => {
    calls.push(u);
    if (u.includes("/_apis/identities")) return identity();
    if (u.includes("/workitemsearchresults")) return new Response("{}", { status: 404 });
    if (u.includes("/wiql")) return Response.json({ workItems: [{ id: 7 }] });
    if (u.includes("/workitemsbatch")) return Response.json({ value: [{ id: 7, rev: 1, fields: fields(7, "Proj") }] });
    if (u.includes("/workitems/5")) return Response.json({ id: 5, rev: 1, fields: fields(5, "Other"), relations: [] });
    return Response.json({});
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

let org = 0;
const deps = (a: ReturnType<typeof ado>, over: Partial<LocalSuggestDeps> = {}): LocalSuggestDeps => ({
  getToken: async () => "ado-token",
  getAdoUrls: async () => adoUrlsFor("my-org"),
  // A fresh org id per test, so the page-level caches never carry over between tests.
  org: { id: `org-${++org}`, name: "my-org" },
  user: { id: "user-id", displayName: "A User" },
  projectId: "11111111-2222-3333-4444-555555555555",
  projectName: "Proj",
  fetchFn: a.fetchFn,
  ...over,
});

describe("localSuggestions", () => {
  test("# with text searches the project", async () => {
    const a = ado();
    const refs = await localSuggestions(deps(a)).suggestWorkItems("item");
    expect(refs.map((r) => r.id)).toEqual([7]);
    expect(a.calls.some((u) => u.startsWith("https://dev.azure.com/my-org/") && u.includes("/wiql"))).toBe(true);
  });

  test("# with an id from another project is not offered", async () => {
    const a = ado();
    const refs = await localSuggestions(deps(a)).suggestWorkItems("5");
    expect(a.calls.some((u) => u.includes("/workitems/5"))).toBe(true);
    expect(refs.map((r) => r.id)).not.toContain(5);
  });

  test("@ finds people in the organization's identities", async () => {
    const a = ado(() => Response.json({ value: [{ id: "k1", providerDisplayName: "Kim Berg", properties: { Account: { $value: "kim@example.com" } } }] }));
    expect(await localSuggestions(deps(a)).suggestPeople("Kim")).toContainEqual({ displayName: "Kim Berg", uniqueName: "kim@example.com" });
  });

  test("@ falls back to the project's people when identity search is refused", async () => {
    const a = ado(() => new Response("{}", { status: 403 }));
    expect(await localSuggestions(deps(a)).suggestPeople("Ann")).toEqual([{ displayName: "Ann Lind", uniqueName: "ann@example.com" }]);
  });

  test("a failed token throws SuggestionsFailed, and no call is made", async () => {
    const a = ado();
    const s = localSuggestions(deps(a, { getToken: () => Promise.reject(new Error("no token")) }));
    await expect(s.suggestWorkItems("item")).rejects.toBeInstanceOf(SuggestionsFailed);
    await expect(s.suggestPeople("Ann")).rejects.toBeInstanceOf(SuggestionsFailed);
    expect(a.calls).toEqual([]);
  });

  test("unknown ADO addresses throw SuggestionsFailed, and no call is made", async () => {
    const a = ado();
    await expect(localSuggestions(deps(a, { getAdoUrls: async () => null })).suggestWorkItems("item")).rejects.toBeInstanceOf(SuggestionsFailed);
    expect(a.calls).toEqual([]);
  });

  test("no call goes anywhere but Azure DevOps", async () => {
    const a = ado();
    const s = localSuggestions(deps(a));
    await s.suggestWorkItems("5");
    await s.suggestPeople("Ann");
    expect(a.calls.length).toBeGreaterThan(0);
    for (const u of a.calls) expect(u).toMatch(/^https:\/\/([a-z]+\.)?dev\.azure\.com\/my-org\//);
  });
});
