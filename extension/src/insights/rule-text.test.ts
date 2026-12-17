import { expect, test } from "vitest";
import { runRuleChecks, type InsightsItem } from "@boardmate/shared/src/ai/engine/insights/rules";
import { INSIGHTS_CHECKS } from "@boardmate/shared/src/insights";
import { enInsightsPanel, fill } from "../i18n/en-insights-panel";

// The rule checks' English lives twice: in the engine (rules.ts, the text without a translation) and in the string file
// (rule.<key>, what translations translate). These items reach every key; the two must say the same.
const BASE: InsightsItem = {
  id: 1, rev: 1, title: "Export report", type: "Bug", category: "Microsoft.BugCategory", assignedTo: "", iterationPath: "P",
  stateCategory: "Proposed", description: "", descriptionIsRepro: true, acceptance: "", relations: [],
};
const ITEMS: InsightsItem[] = [
  BASE,
  { ...BASE, descriptionIsRepro: false },
  { ...BASE, descriptionIsRepro: false, description: "export report", acceptance: Array.from({ length: 9 }, (_, i) => `c${i}`).join("\n") },
  { ...BASE, description: "See #7", acceptance: "ok", iterationPath: "P\\S1", stateCategory: "Resolved" },
  { ...BASE, description: "Blocked by the API", acceptance: "ok", iterationPath: "P\\S1", assignedTo: "Ann", stateCategory: "Resolved",
    relations: [{ rel: "System.LinkTypes.Hierarchy-Reverse", id: 2 }, { rel: "Microsoft.VSTS.Common.TestedBy-Forward", id: 3 }] },
  { ...BASE, description: "Fine text", acceptance: "ok", stateCategory: "Proposed" },
];

test("every rule result has a key whose English matches the engine's text", () => {
  const all = INSIGHTS_CHECKS.map((c) => c.id);
  const results = ITEMS.flatMap((item) => runRuleChecks(item, all));
  const table = enInsightsPanel as Record<string, string>;
  const keys = new Set<string>();
  for (const r of results) {
    expect(r.key, r.title).toBeDefined();
    keys.add(r.key!);
    expect(fill(table[`rule.${r.key}`]!, r.values ?? {})).toBe(r.title);
    if (r.detail) expect(fill(table[`rule.${r.key}.detail`]!, r.values ?? {})).toBe(r.detail);
  }
  const listed = Object.keys(table).filter((k) => /^rule\.[\w-]+\.[\w-]+$/.test(k)).map((k) => k.slice(5));
  expect([...keys].sort()).toEqual(listed.sort());
});
