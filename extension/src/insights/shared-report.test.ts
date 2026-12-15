import { test, expect } from "vitest";
import type { CheckResult, InsightsReport } from "@boardmate/shared/src/insights";
import type { DataStore } from "../settings/settings-store";
import { loadSharedReport, saveSharedReport } from "./shared-report";

function memory(): { ds: DataStore; store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  return { store, ds: { getValue: async (k) => store.get(k) as never, setValue: async (k, v) => void store.set(k, v) } };
}

const results: CheckResult[] = [
  { check: "description", status: "ok", title: "Description present" },
  { check: "acceptance", status: "gap", title: "Acceptance criteria missing", role: "acceptance" },
  { check: "who-what-why", status: "ok", title: "Clear who, what, why" },
];
const rules = { rev: 7, results: results.slice(0, 2) };
const report: InsightsReport = { rev: 7, score: 67, results, decisions: [], questions: [{ text: "How far ahead?", source: { kind: "item", id: 51, label: "description" } }] };
const AT = "2026-10-27T14:05:00.000Z";

test("a saved report is read back for the same revision and set of checks, with when it was made", async () => {
  const { ds, store } = memory();
  await saveSharedReport(ds, "proj", 51, report, rules, AT);
  expect(store.has("insights:proj:51")).toBe(true);
  expect(await loadSharedReport(ds, "proj", 51, rules)).toEqual({ report, analyzedAt: AT });
});

test("another revision or another set of checks gives no report (the work item or the settings changed)", async () => {
  const { ds } = memory();
  await saveSharedReport(ds, "proj", 51, report, rules, AT);
  expect(await loadSharedReport(ds, "proj", 51, { ...rules, rev: 8 })).toBeNull();
  expect(await loadSharedReport(ds, "proj", 51, { rev: 7, results: results.slice(0, 1) })).toBeNull();
  expect(await loadSharedReport(ds, "other", 51, rules)).toBeNull();
});

test("the stored document is untrusted (any user can write it): the score is recomputed, unknown checks and bad fields dropped", async () => {
  const { ds, store } = memory();
  await saveSharedReport(ds, "proj", 51, report, rules, AT);
  const doc = store.get("insights:proj:51") as { report: Record<string, unknown> };
  doc.report.score = 100;
  doc.report.results = [
    ...results,
    { check: "made-up", status: "ok", title: "x" },
    { check: "error-cases", status: "great", title: "x" },
    { check: "vague-words", status: "gap", title: 5 },
    { check: "contradictions", status: "ok", title: "No contradictions", role: "evil" },
  ];
  const got = await loadSharedReport(ds, "proj", 51, rules);
  expect(got?.report.score).toBe(75); // 3 ok of 4 judged, never the stored 100
  expect(got?.report.results.map((r) => r.check)).toEqual(["description", "acceptance", "who-what-why", "contradictions"]);
  expect(got?.report.results[3]).toEqual({ check: "contradictions", status: "ok", title: "No contradictions" });
});

test("a broken document, a read error or a write error never breaks the panel", async () => {
  const { ds, store } = memory();
  store.set("insights:proj:51", { v: 1, nonsense: true });
  expect(await loadSharedReport(ds, "proj", 51, rules)).toBeNull();
  const failing: DataStore = {
    getValue: async () => {
      throw new Error("read failed");
    },
    setValue: async () => {
      throw new Error("conflict");
    },
  };
  expect(await loadSharedReport(failing, "proj", 51, rules)).toBeNull();
  await expect(saveSharedReport(failing, "proj", 51, report, rules, AT)).resolves.toBeUndefined();
});
