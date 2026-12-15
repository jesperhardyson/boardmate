import { test, expect, afterEach } from "vitest";
import { loadReport, saveReport, MAX_CACHED_REPORTS, INSIGHTS_CACHE_VERSION } from "./insights-cache";
import type { CheckResult } from "@boardmate/shared/src/insights";

afterEach(() => sessionStorage.clear());
const report = { rev: 4, score: 62, results: [], decisions: [], questions: [] };
const rule = (check: CheckResult["check"]): CheckResult => ({ check, status: "ok", title: check });
/** The rule response for the work item: the revision and the checks that apply to the type. */
const RULES = { rev: 4, results: [rule("description"), rule("acceptance")] };
const KEY = `boardmate.insights.v${INSIGHTS_CACHE_VERSION}.p1.10`;

test("a saved report only applies to the same revision and the same project", () => {
  saveReport("p1", 10, report, RULES);
  expect(loadReport("p1", 10, RULES)).toEqual(report);
  expect(loadReport("p1", 10, { ...RULES, rev: 5 })).toBeNull();
  expect(loadReport("p2", 10, RULES)).toBeNull();
  expect(sessionStorage.getItem(KEY)).not.toBeNull();
  expect(localStorage.length).toBe(0);
});

test("the report only applies when the rule response's checks are exactly the same; otherwise it's dropped", () => {
  saveReport("p1", 10, report, RULES);
  // The order doesn't matter.
  expect(loadReport("p1", 10, { rev: 4, results: [rule("acceptance"), rule("description")] })).toEqual(report);
  // The type no longer has AC (e.g. after #98 or a changed process): the report is stale and removed.
  expect(loadReport("p1", 10, { rev: 4, results: [rule("description")] })).toBeNull();
  expect(sessionStorage.getItem(KEY)).toBeNull();
  saveReport("p1", 10, report, RULES);
  expect(loadReport("p1", 10, { rev: 4, results: [...RULES.results, rule("parent")] })).toBeNull();
});

test("older entries (before the version, without a set of checks or with another version) are never used", () => {
  sessionStorage.setItem("boardmate.insights.p1.10", JSON.stringify(report));
  expect(loadReport("p1", 10, RULES)).toBeNull();
  sessionStorage.setItem(KEY, JSON.stringify({ v: INSIGHTS_CACHE_VERSION - 1, checks: ["acceptance", "description"], report }));
  expect(loadReport("p1", 10, RULES)).toBeNull();
  expect(sessionStorage.getItem(KEY)).toBeNull();
  sessionStorage.setItem(KEY, JSON.stringify(report));
  expect(loadReport("p1", 10, RULES)).toBeNull();
});

test("broken storage or the wrong shape gives null; a throwing storage doesn't crash", () => {
  sessionStorage.setItem(KEY, "{broken");
  expect(loadReport("p1", 10, RULES)).toBeNull();
  sessionStorage.setItem(KEY, JSON.stringify({ v: INSIGHTS_CACHE_VERSION, checks: ["acceptance", "description"], report: { rev: 4 } }));
  expect(loadReport("p1", 10, RULES)).toBeNull();
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = () => {
    throw new Error("full");
  };
  try {
    expect(() => saveReport("p1", 10, report, RULES)).not.toThrow();
  } finally {
    Storage.prototype.setItem = orig;
  }
});

test("the cache cleans itself: only the latest reports are kept", () => {
  expect(MAX_CACHED_REPORTS).toBe(30);
  for (let id = 1; id <= MAX_CACHED_REPORTS + 5; id++) saveReport("p1", id, report, RULES);
  const reports = Object.keys(sessionStorage).filter((k) => /^boardmate\.insights\.v\d+\.p1\.\d+$/.test(k));
  expect(reports).toHaveLength(MAX_CACHED_REPORTS);
  // The oldest have dropped out, the latest remain.
  expect(loadReport("p1", 1, RULES)).toBeNull();
  expect(loadReport("p1", 5, RULES)).toBeNull();
  expect(loadReport("p1", 6, RULES)).toEqual(report);
  expect(loadReport("p1", MAX_CACHED_REPORTS + 5, RULES)).toEqual(report);
});

test("saving a work item again moves it to the front of the queue, so it isn't removed needlessly", () => {
  for (let id = 1; id <= MAX_CACHED_REPORTS; id++) saveReport("p1", id, report, RULES);
  saveReport("p1", 1, report, RULES); // work item 1 again: now the latest
  saveReport("p1", 999, report, RULES); // pushes out the oldest, which is now work item 2
  expect(loadReport("p1", 1, RULES)).toEqual(report);
  expect(loadReport("p1", 2, RULES)).toBeNull();
});

test("a broken index is reset without anything crashing", () => {
  sessionStorage.setItem(`boardmate.insights.v${INSIGHTS_CACHE_VERSION}.index`, "{broken");
  expect(() => saveReport("p1", 1, report, RULES)).not.toThrow();
  expect(loadReport("p1", 1, RULES)).toEqual(report);
});
