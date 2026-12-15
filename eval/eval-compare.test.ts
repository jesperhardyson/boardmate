import { test, expect } from "vitest";
import {
  addUsage,
  checkQuestionFile,
  compareModels,
  formatComparison,
  formatUsage,
  isKnownExpectation,
  parseEvalArgs,
  selectQuestions,
  type ModelRun,
} from "./eval-compare";
import { scoreRun } from "./eval-match";

test("parseEvalArgs: without flags the current behavior applies", () => {
  expect(parseEvalArgs([])).toEqual({ models: null, real: false });
});

test("parseEvalArgs: --limit N and --only 1,3 (question numbers) for a cheap smoke run", () => {
  expect(parseEvalArgs(["--limit", "15"])).toEqual({ models: null, real: false, limit: 15 });
  expect(parseEvalArgs(["--only=1, 3,3"])).toEqual({ models: null, real: false, only: [1, 3] });
  expect(() => parseEvalArgs(["--limit", "0"])).toThrow(/--limit/);
  expect(() => parseEvalArgs(["--limit", "x"])).toThrow(/--limit/);
  expect(() => parseEvalArgs(["--only", "a"])).toThrow(/--only/);
});

test("selectQuestions: --only picks by number (1-based), --limit takes the first N", () => {
  const qs = ["a", "b", "c", "d"];
  expect(selectQuestions(qs, { models: null, real: false })).toEqual(qs);
  expect(selectQuestions(qs, { models: null, real: false, limit: 2 })).toEqual(["a", "b"]);
  expect(selectQuestions(qs, { models: null, real: false, only: [4, 1, 9] })).toEqual(["a", "d"]);
});

test("addUsage sums a run's tokens; formatUsage shows in, out, cached and the cached share", () => {
  const total = { tokensIn: 0, tokensOut: 0, cachedIn: 0 };
  addUsage(total, { tokensIn: 1000, tokensOut: 10, cachedIn: 800 });
  addUsage(total, { tokensIn: 1000, tokensOut: 20 });
  expect(total).toEqual({ tokensIn: 2000, tokensOut: 30, cachedIn: 800 });
  expect(formatUsage(total)).toBe("tokens in 2,000 (cached 800, 40 %) · out 30");
  expect(formatUsage({ tokensIn: 0, tokensOut: 0, cachedIn: 0 })).toBe("tokens in 0 (cached 0, 0 %) · out 0");
});

test("parseEvalArgs: --models a,b (and --models=a,b) and --real", () => {
  expect(parseEvalArgs(["--models", "gpt-4o-mini,gpt-4.1"])).toEqual({ models: ["gpt-4o-mini", "gpt-4.1"], real: false });
  expect(parseEvalArgs(["--models=a, b ,a", "--real"])).toEqual({ models: ["a", "b"], real: true });
  expect(parseEvalArgs(["--real"])).toEqual({ models: null, real: true });
});

test("parseEvalArgs: an empty model list or unknown flag gives a clear error", () => {
  expect(() => parseEvalArgs(["--models"])).toThrow(/--models/);
  expect(() => parseEvalArgs(["--models", ","])).toThrow(/--models/);
  expect(() => parseEvalArgs(["--model", "x"])).toThrow(/unknown flag/);
});

test("isKnownExpectation: null and known tools, not removed ones", () => {
  const known = new Set(["get_work_item", "list_areas"]);
  expect(isKnownExpectation(null, known)).toBe(true);
  expect(isKnownExpectation("list_areas", known)).toBe(true);
  expect(isKnownExpectation("old_tool", known)).toBe(false);
});

test("scoreRun: an unknown tool is counted separately and is not part of the accuracy", () => {
  expect(scoreRun(["hit", "miss", "unknown-tool", "unknown-tool", "error"])).toEqual({
    hits: 1,
    misses: 1,
    errors: 1,
    unknownTools: 2,
    scored: 2,
    accuracyPct: 50,
  });
});

const runs: ModelRun[] = [
  {
    model: "gpt-4o-mini",
    results: [
      { set: "own", question: "What does #5 say?", outcome: "hit", tool: "get_work_item" },
      { set: "own", question: "Which areas are there?", outcome: "hit", tool: "list_areas" },
      { set: "real", question: "and who owns it?", outcome: "miss", tool: "search_work_items" },
      { set: "real", question: "run old", outcome: "unknown-tool", tool: null },
    ],
  },
  {
    model: "gpt-4.1",
    results: [
      { set: "own", question: "What does #5 say?", outcome: "hit", tool: "get_work_item" },
      { set: "own", question: "Which areas are there?", outcome: "miss", tool: null },
      { set: "real", question: "and who owns it?", outcome: "error", tool: null },
      { set: "real", question: "run old", outcome: "unknown-tool", tool: "x" },
    ],
  },
];

test("compareModels: accuracy per model and question set", () => {
  const c = compareModels(runs);
  expect(c.rows.map((r) => [r.model, r.own.accuracyPct, r.real?.accuracyPct ?? null])).toEqual([
    ["gpt-4o-mini", 100, 0],
    ["gpt-4.1", 50, null],
  ]);
  expect(c.rows[0].real?.unknownTools).toBe(1);
});

test("compareModels: questions where the models chose different tools (errors shown as error)", () => {
  const c = compareModels(runs);
  expect(c.disagreements).toEqual([
    { set: "own", question: "Which areas are there?", tools: { "gpt-4o-mini": "list_areas", "gpt-4.1": null } },
    { set: "real", question: "and who owns it?", tools: { "gpt-4o-mini": "search_work_items", "gpt-4.1": "error" } },
    { set: "real", question: "run old", tools: { "gpt-4o-mini": null, "gpt-4.1": "x" } },
  ]);
});

test("compareModels: without real questions there is no column for them", () => {
  const own = runs.map((r) => ({ ...r, results: r.results.filter((x) => x.set === "own") }));
  expect(compareModels(own).rows.every((r) => r.real === null)).toBe(true);
});

test("formatComparison: table with own and real questions as separate columns, and different choices", () => {
  const text = formatComparison(compareModels(runs));
  expect(text).toContain("Comparison");
  expect(text).toMatch(/gpt-4o-mini\s+\|\s+2\/2 \(100\.0 %\)\s+\|\s+0\/1 \(0\.0 %\), 1 unknown tool/);
  expect(text).toMatch(/gpt-4.1\s+\|\s+1\/2 \(50\.0 %\)\s+\|\s+–, 1 unknown tool, 1 error/);
  expect(text).toContain("Which areas are there?");
  expect(text).toContain("gpt-4.1: (no tool)");
  const ownOnly = formatComparison(compareModels(runs.map((r) => ({ ...r, results: r.results.filter((x) => x.set === "own") }))));
  expect(ownOnly).not.toContain("Real");
});

test("checkQuestionFile: a list in the questions.json format is accepted", () => {
  const list = [
    { question: "a", expectTool: "list_areas", note: "real question, saved 2026-10-21" },
    { question: "b", expectTool: null, history: [{ role: "user", content: "x" }, { role: "assistant", content: "y" }] },
  ];
  expect(checkQuestionFile(list, "real-questions.json")).toBe(list);
});

test("checkQuestionFile: a wrong shape stops with file name and index", () => {
  expect(() => checkQuestionFile({}, "real-questions.json")).toThrow(/real-questions.json: not a list/);
  expect(() => checkQuestionFile([{ question: "a", expectTool: null }, { question: 5, expectTool: null }], "f.json")).toThrow(/f.json\[1\]/);
  expect(() => checkQuestionFile([{ question: "a" }], "f.json")).toThrow(/f.json\[0\]/);
  expect(() => checkQuestionFile([{ question: "a", expectTool: null, history: [{ role: "system", content: "x" }] }], "f.json")).toThrow(/f.json\[0\]/);
});

test("checkQuestionFile: insightsHelp and already made tool calls (seedTools) are checked", () => {
  const help = { check: "error-cases", workItemId: 3, title: "Missing error cases" };
  const seed = [{ name: "get_work_item", args: { id: 3 }, result: "{}" }];
  const ok = [{ question: "a", expectTool: "propose_field_update", insightsHelp: help, seedTools: seed, rejectArgText: { newValue: ["x"] } }];
  expect(checkQuestionFile(ok, "f.json")).toBe(ok);
  for (const bad of [
    { rejectArgText: ["x"] },
    { rejectArgText: { newValue: "x" } },
    { rejectArgText: { newValue: [5] } },
    { insightsHelp: { ...help, check: "unknown" } },
    { insightsHelp: { ...help, workItemId: 0 } },
    { seedTools: {} },
    { seedTools: [{ name: "get_work_item", args: { id: 3 } }] },
    { seedTools: [{ name: 5, args: {}, result: "{}" }] },
  ]) {
    expect(() => checkQuestionFile([{ question: "a", expectTool: null, ...bad }], "f.json"), JSON.stringify(bad)).toThrow(/f.json\[0\]/);
  }
});

