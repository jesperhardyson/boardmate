import { test, expect, vi } from "vitest";
import { insightsMenuState, refreshForm } from "./insights-menu";
import type { CheckResult, InsightsReport } from "@boardmate/shared/src/insights";

const r = (check: CheckResult["check"], status: CheckResult["status"]): CheckResult => ({ check, status, title: check });
const report = (results: CheckResult[], score: number | null): InsightsReport => ({ rev: 4, score, results, decisions: [], questions: [] });

test("analyzing", () => {
  expect(insightsMenuState({ busy: true })).toEqual({ detail: "Analyzing…", count: null });
});

test("no analysis: the rule checks' issues give the number, otherwise Analyze work item", () => {
  expect(insightsMenuState({})).toEqual({ detail: "Analyze work item", count: null });
  expect(insightsMenuState({ rules: [r("description", "ok")] })).toEqual({ detail: "Analyze work item", count: null });
  expect(insightsMenuState({ rules: [r("description", "gap"), r("acceptance", "gap")] })).toEqual({
    detail: "2 things to fix · analyze for more",
    count: 2,
  });
  expect(insightsMenuState({ rules: [r("description", "gap")] }).detail).toBe("1 thing to fix · analyze for more");
});

test("with a report: count and spec health, or nothing to fix", () => {
  expect(insightsMenuState({ report: report([r("description", "gap"), r("vague-words", "gap"), r("questions", "gap")], 62) })).toEqual({
    detail: "2 things to fix · spec health 62",
    count: 2,
  });
  expect(insightsMenuState({ report: report([r("description", "ok")], 100) })).toEqual({ detail: "Spec health 100 · nothing to fix", count: null });
});

test("refreshForm: an untouched form is reloaded; a changed one is left (dirty); errors give failed", async () => {
  const getId = async () => 7;
  const clean = { getId, isDirty: vi.fn(async () => false), refresh: vi.fn(async () => {}) };
  expect(await refreshForm(clean, 7)).toBe("refreshed");
  expect(clean.refresh).toHaveBeenCalled();
  const dirty = { getId, isDirty: vi.fn(async () => true), refresh: vi.fn(async () => {}) };
  expect(await refreshForm(dirty, 7)).toBe("dirty");
  expect(dirty.refresh).not.toHaveBeenCalled();
  const broken = { getId, isDirty: vi.fn(async () => false), refresh: vi.fn(async () => Promise.reject(new Error("x"))) };
  expect(await refreshForm(broken, 7)).toBe("failed");
  // The form now shows another work item: nothing is reloaded.
  const moved = { getId, isDirty: vi.fn(async () => false), refresh: vi.fn(async () => {}) };
  expect(await refreshForm(moved, 3)).toBe("other");
  expect(moved.refresh).not.toHaveBeenCalled();
});
