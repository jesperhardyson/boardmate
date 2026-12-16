import { test, expect, vi } from "vitest";
import {
  MAX_OVERVIEW_PROJECTS,
  activeFor,
  buildOverview,
  hiddenCounts,
  loadOverview,
  scopeChanges,
  shortSummary,
  overviewCells,
  type OrgScope,
} from "./org-overview";

const P = [
  { id: "p1", name: "Tailspin" },
  { id: "p2", name: "Finance" },
  { id: "p3", name: "Archive" },
];

const settings = [
  { id: "org", activateEverywhere: false, enabledProjects: ["p1"] },
  { id: "project:p2", projectEnabled: true, __etag: 3 },
  { id: "insights:p1", enabled: true, checks: [], types: null },
  { id: "insights:p2", enabled: false, checks: [], types: null },
  { id: "childgen:p1", pairs: [{ parentType: "A", childType: "B", relation: "child" }, { parentType: "B", childType: "C", relation: "child" }] },
  { id: "capabilities:p2", wiki: false, adoDocs: true, repoDocs: true },
  { id: "code:p2", enabled: true, repos: "all", pullRequests: true, files: true, diff: false },
  { id: "hidden-org-templates:p1", hiddenIds: ["org-1", "default-description"] },
  { id: "hidden-org-templates:p2", hiddenIds: ["org-1"] },
  { id: "context:p1", text: "long project context that isn't used" },
];
const templates = [{ id: "tmpl:p1:a" }, { id: "tmpl:p1:b" }, { id: "tmpl:p2:c" }, { id: "tmpl:unknown:d" }];

test("buildOverview: one row per project in ADO's list, with defaults for missing documents", () => {
  const o = buildOverview(P, settings, templates);
  expect(o.total).toBe(3);
  expect(o.rows.map((r) => r.name)).toEqual(["Tailspin", "Finance", "Archive"]);
  expect(o.rows[0]!.facts).toEqual({ projectEnabled: false, insights: true, pairs: 2, sources: ["wiki"], ownTemplates: 2, hidden: ["org-1", "default-description"] });
  expect(o.rows[1]!.facts).toEqual({ projectEnabled: true, insights: false, pairs: 0, sources: ["repoDocs", "code"], ownTemplates: 1, hidden: ["org-1"] });
  // No documents: Insights on and Wiki + ADO help on (same defaults as the engine).
  expect(o.rows[2]!.facts).toEqual({ projectEnabled: false, insights: true, pairs: 0, sources: ["wiki"], ownTemplates: 0, hidden: [] });
});

test("buildOverview: a document with the wrong shape gives 'couldn't read' for that project only", () => {
  const o = buildOverview(P, [{ id: "insights:p2", enabled: "yes" }, { id: "childgen:p3", pairs: "x" }], []);
  expect(o.rows[0]!.facts).not.toBeNull();
  expect(o.rows[1]!.facts).toBeNull();
  expect(o.rows[2]!.facts).toBeNull();
});

test("buildOverview: at most MAX_OVERVIEW_PROJECTS rows, total is the whole list", () => {
  const many = Array.from({ length: MAX_OVERVIEW_PROJECTS + 5 }, (_, i) => ({ id: `id${i}`, name: `P${i}` }));
  const o = buildOverview(many, [], []);
  expect(o.rows).toHaveLength(MAX_OVERVIEW_PROJECTS);
  expect(o.total).toBe(MAX_OVERVIEW_PROJECTS + 5);
});

test("activeFor: the organization before the project's own choice; follows the draft's scope", () => {
  const o = buildOverview(P, settings, templates);
  const selected: OrgScope = { mode: "selected", projects: ["p1"] };
  expect(o.rows.map((r) => activeFor(selected, r))).toEqual(["org", "project", "off"]);
  expect(o.rows.map((r) => activeFor({ mode: "all", projects: [] }, r))).toEqual(["org", "org", "org"]);
  // "Projects decide": selected projects don't count.
  expect(o.rows.map((r) => activeFor({ mode: "off", projects: ["p1"] }, r))).toEqual(["off", "project", "off"]);
});

test("shortSummary and overviewCells", () => {
  const o = buildOverview(P, settings, templates);
  const scope: OrgScope = { mode: "selected", projects: ["p1"] };
  expect(shortSummary(o.rows[0]!, activeFor(scope, o.rows[0]!))).toBe("Insights · Break down · Wiki");
  expect(shortSummary(o.rows[1]!, "project")).toBe("Repo · Code");
  expect(shortSummary(o.rows[2]!, "off")).toBe("Off");
  expect(shortSummary({ ...o.rows[2]!, facts: null }, "off")).toBe("Couldn't read");

  expect(overviewCells(o.rows[0]!, "org", "organization")).toEqual({ active: "By the organization", insights: "On", generator: "2 breakdowns", sources: "Wiki", templates: "2 from project · 2 hidden" });
  expect(overviewCells(o.rows[1]!, "project", "organization")).toEqual({ active: "By the project", insights: "—", generator: "—", sources: "Repo, Code", templates: "1 from project · 1 hidden" });
  expect(overviewCells(o.rows[2]!, "off", "organization")).toEqual({ active: "Off", insights: "—", generator: "—", sources: "—", templates: "—" });
});

test("unreadable documents: On shows only the organization's choice; code without repos doesn't count", () => {
  const o = buildOverview(P, [{ id: "insights:p1", enabled: 1 }, { id: "code:p2", enabled: true, repos: [], pullRequests: true, files: true, diff: false }], []);
  expect(overviewCells(o.rows[0]!, "off", "organization").active).toBe("—");
  expect(overviewCells(o.rows[0]!, "org", "organization").active).toBe("By the organization");
  expect(o.rows[1]!.facts?.sources).toEqual(["wiki"]);
  expect(overviewCells(o.rows[2]!, "project", "organization").generator).toBe("—");
});

test("hiddenCounts: in how many projects each template is hidden", () => {
  const counts = hiddenCounts(buildOverview(P, settings, templates));
  expect(counts.get("org-1")).toBe(2);
  expect(counts.get("default-description")).toBe(1);
  expect(counts.get("other")).toBeUndefined();
});

test("scopeChanges: the mode counts as one change, selected projects as a set only in Selected mode", () => {
  const saved: OrgScope = { mode: "selected", projects: ["a", "b"] };
  expect(scopeChanges(saved, { mode: "selected", projects: ["b", "a"] })).toBe(0);
  expect(scopeChanges(saved, { mode: "selected", projects: ["a", "c"] })).toBe(2);
  expect(scopeChanges(saved, { mode: "all", projects: ["a", "b"] })).toBe(1);
  expect(scopeChanges({ mode: "off", projects: [] }, { mode: "all", projects: ["x"] })).toBe(1);
});

test("loadOverview: two reads; a collection never written to is empty, other errors are thrown", async () => {
  const getDocuments = vi.fn(async (c: string) => (c === "settings" ? settings : templates));
  const o = await loadOverview({ getDocuments }, P, () => false);
  expect(getDocuments.mock.calls.map((c) => c[0])).toEqual(["settings", "prompt-templates-project"]);
  expect(o.rows[0]!.facts?.ownTemplates).toBe(2);

  const missing = Object.assign(new Error("not found"), { status: 404 });
  const empty = await loadOverview({ getDocuments: async () => { throw missing; } }, P, (e) => e === missing);
  expect(empty.rows[0]!.facts?.insights).toBe(true);

  await expect(loadOverview({ getDocuments: async () => { throw new Error("network"); } }, P, () => false)).rejects.toThrow("network");

});

test("buildOverview: shared Insights reports (insights:<project>:<id>) are skipped, the project's Insights setting stays", () => {
  const reports = Array.from({ length: 50 }, (_, i) => ({ id: `insights:p1:${i}`, v: 1, report: { results: "big" } }));
  expect(buildOverview(P, [...settings, ...reports], templates)).toEqual(buildOverview(P, settings, templates));
  expect(buildOverview(P, [...settings, ...reports], templates).rows[0]!.facts!.insights).toBe(true);
});

test("overviewCells: On by the organization's choice uses the page's scope word", () => {
  const o = buildOverview(P, [], []);
  expect(overviewCells(o.rows[0]!, "org", "collection").active).toBe("By the collection");
});
