import { test, expect } from "vitest";
import {
  INSIGHTS_CHECKS,
  DEFAULT_INSIGHTS_SETTINGS,
  checkInsightsSettings,
  insightsScore,
  scoreLabel,
  insightsAppliesTo,
  insightsIssueCount,
  type CheckResult,
} from "./insights";

test("the catalog: 18 checks in a fixed order, with kind and default state", () => {
  expect(INSIGHTS_CHECKS.map((c) => c.id)).toEqual([
    "description",
    "acceptance",
    "parent",
    "sprint-assigned",
    "unlinked-dependencies",
    "test-cases",
    "too-large",
    "who-what-why",
    "testable-criteria",
    "error-cases",
    "vague-words",
    "contradictions",
    "questions",
    "decisions",
    "gdpr",
    "accessibility",
    "security",
    "project-rules",
  ]);
  const off = INSIGHTS_CHECKS.filter((c) => !c.defaultOn).map((c) => c.id);
  expect(off).toEqual(["parent", "test-cases", "too-large", "gdpr", "accessibility", "security", "project-rules"]);
  expect(INSIGHTS_CHECKS.filter((c) => c.kind === "rule")).toHaveLength(7);
  expect(DEFAULT_INSIGHTS_SETTINGS).toEqual({
    enabled: true,
    checks: INSIGHTS_CHECKS.filter((c) => c.defaultOn).map((c) => c.id),
    types: null,
  });
});

test("checkInsightsSettings: unknown ids and duplicates are dropped, types are capped; wrong shape gives null", () => {
  expect(
    checkInsightsSettings({ enabled: false, checks: ["description", "unknown", "description", "gdpr"], types: ["A", "A", "x".repeat(129), 3] }),
  ).toEqual({ enabled: false, checks: ["description", "gdpr"], types: ["A"] });
  expect(checkInsightsSettings({ enabled: true, checks: [], types: null })).toEqual({ enabled: true, checks: [], types: null });
  expect(checkInsightsSettings({ enabled: "yes", checks: [] })).toBeNull();
  expect(checkInsightsSettings({ enabled: true, checks: "description" })).toBeNull();
  expect(checkInsightsSettings(null)).toBeNull();
  const many = Array.from({ length: 250 }, (_, i) => `T${i}`);
  expect(checkInsightsSettings({ enabled: true, checks: [], types: many })?.types).toHaveLength(200);
});

const r = (check: CheckResult["check"], status: CheckResult["status"]): CheckResult => ({ check, status, title: check });

test("insightsScore: the share of ok among assessed; unknown, questions and decisions are not counted; nothing assessed gives null", () => {
  expect(insightsScore([r("description", "ok"), r("acceptance", "gap"), r("vague-words", "ok")])).toBe(67);
  expect(insightsScore([r("description", "ok"), r("acceptance", "unknown"), r("questions", "gap"), r("decisions", "gap")])).toBe(100);
  expect(insightsScore([r("acceptance", "unknown")])).toBeNull();
  expect(insightsScore([])).toBeNull();
});

test("scoreLabel: below 50 needs work, 50–79 needs review, from 80 ready", () => {
  expect(scoreLabel(49)).toBe("needs work");
  expect(scoreLabel(50)).toBe("needs review");
  expect(scoreLabel(79)).toBe("needs review");
  expect(scoreLabel(80)).toBe("ready");
});

test("insightsAppliesTo: off gives false; null types gives all; otherwise only selected types", () => {
  expect(insightsAppliesTo({ ...DEFAULT_INSIGHTS_SETTINGS, enabled: false }, "T")).toBe(false);
  expect(insightsAppliesTo(DEFAULT_INSIGHTS_SETTINGS, "T")).toBe(true);
  expect(insightsAppliesTo({ ...DEFAULT_INSIGHTS_SETTINGS, types: ["A"] }, "T")).toBe(false);
  expect(insightsAppliesTo({ ...DEFAULT_INSIGHTS_SETTINGS, types: ["A"] }, "A")).toBe(true);
});

test("insightsIssueCount: issues that count in the score (not questions, decisions or unknown)", () => {
  expect(insightsIssueCount([r("description", "gap"), r("acceptance", "unknown"), r("questions", "gap"), r("vague-words", "gap"), r("error-cases", "ok")])).toBe(2);
});
