import { test, expect, vi, afterEach } from "vitest";
import { clearQuestions, loadQuestions } from "../testquestions/store";
import {
  countQuestions,
  isToolName,
  MAX_HISTORY_CHARS,
  MAX_QUESTION_CHARS,
  MAX_QUESTIONS,
  questionFromHistory,
  saveQuestion,
  storeQuestions,
  testQuestionsKey,
  type SavedQuestion,
} from "./test-questions";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const history = [
  { role: "user" as const, content: "What does #5 say?", at: 1, tool: "get_work_item" },
  { role: "assistant" as const, content: "Work item #5 is about sign-in.", at: 2 },
  { role: "user" as const, content: "and who owns it?", at: 3, tool: "find_person" },
  { role: "assistant" as const, content: "Anna.", at: 4 },
  { role: "user" as const, content: "interrupted", at: 5 },
];

test("the key is namespaced per project", () => {
  expect(testQuestionsKey("p1")).toBe("boardmate.testquestions.v1.p1");
});

test("questionFromHistory: the question, the answer's tool and the previous question and answer", () => {
  expect(questionFromHistory(history, 2, 99)).toEqual({
    question: "and who owns it?",
    expectTool: "find_person",
    history: [
      { role: "user", content: "What does #5 say?" },
      { role: "assistant", content: "Work item #5 is about sign-in." },
    ],
    savedAt: 99,
  });
  // The first question has no history.
  expect(questionFromHistory(history, 0, 99)).toEqual({ question: "What does #5 say?", expectTool: "get_work_item", savedAt: 99 });
});

test("questionFromHistory: a null tool (answer without a tool) is saved as null", () => {
  const h = [{ role: "user" as const, content: "hi", at: 1, tool: null }];
  expect(questionFromHistory(h, 0, 1)?.expectTool).toBeNull();
});

test("questionFromHistory: without turn-tools (error/interruption), an assistant turn or a wrong index → null", () => {
  expect(questionFromHistory(history, 4, 1)).toBeNull();
  expect(questionFromHistory(history, 1, 1)).toBeNull();
  expect(questionFromHistory(history, 9, 1)).toBeNull();
  expect(questionFromHistory([{ role: "user", content: "x", tool: "not a name!" }], 0, 1)).toBeNull();
});

test("questionFromHistory: the question is clipped to 1,000 characters, the history to 500 each", () => {
  const long = [
    { role: "user" as const, content: "a".repeat(800), at: 1, tool: "list_areas" },
    { role: "assistant" as const, content: "b".repeat(800), at: 2 },
    { role: "user" as const, content: "c".repeat(1500), at: 3, tool: "list_areas" },
  ];
  const q = questionFromHistory(long, 2, 1)!;
  expect(q.question).toHaveLength(MAX_QUESTION_CHARS);
  expect(q.history!.map((t) => t.content.length)).toEqual([MAX_HISTORY_CHARS, MAX_HISTORY_CHARS]);
});

test("questionFromHistory: a previous question without an answer gives no history", () => {
  const h = [
    { role: "user" as const, content: "stopped", at: 1, interrupted: true },
    { role: "user" as const, content: "new question", at: 2, tool: "list_areas" },
  ];
  expect(questionFromHistory(h, 1, 1)?.history).toBeUndefined();
});

test("saveQuestion saves in localStorage per project and is counted", () => {
  expect(saveQuestion("p1", history, 0, 10)).toBe(true);
  expect(saveQuestion("p1", history, 2, 11)).toBe(true);
  expect(countQuestions("p1")).toBe(2);
  expect(countQuestions("p2")).toBe(0);
  expect(localStorage.getItem(testQuestionsKey("p1"))).not.toBeNull();
  expect(loadQuestions("p1").map((q) => q.question)).toEqual(["What does #5 say?", "and who owns it?"]);
});

test("the same question saved again replaces the old one (no duplicate)", () => {
  saveQuestion("p1", history, 0, 10);
  saveQuestion("p1", history, 0, 20);
  expect(loadQuestions("p1")).toHaveLength(1);
  expect(loadQuestions("p1")[0].savedAt).toBe(20);
});

test("a question without turn-tools isn't saved", () => {
  expect(saveQuestion("p1", history, 4, 10)).toBe(false);
  expect(countQuestions("p1")).toBe(0);
});

test(`at most ${MAX_QUESTIONS} questions: the oldest is dropped`, () => {
  const many: SavedQuestion[] = Array.from({ length: MAX_QUESTIONS }, (_, i) => ({
    question: `question ${i}`,
    expectTool: null,
    savedAt: i,
  }));
  storeQuestions("p1", many);
  saveQuestion("p1", history, 0, 1000);
  const list = loadQuestions("p1");
  expect(list).toHaveLength(MAX_QUESTIONS);
  expect(list[0].question).toBe("question 1");
  expect(list.at(-1)!.question).toBe("What does #5 say?");
});

test("validated on read: broken entries are dropped, broken JSON or a wrong version gives an empty list", () => {
  const key = testQuestionsKey("p1");
  localStorage.setItem(
    key,
    JSON.stringify({
      v: 1,
      questions: [
        { question: "ok", expectTool: "list_areas", savedAt: 1 },
        { question: "x".repeat(MAX_QUESTION_CHARS + 1), expectTool: null, savedAt: 1 },
        { question: "wrong tool", expectTool: "<script>", savedAt: 1 },
        { question: "wrong history", expectTool: null, savedAt: 1, history: [{ role: "system", content: "x" }] },
        { question: "", expectTool: null, savedAt: 1 },
        "junk",
      ],
    }),
  );
  expect(loadQuestions("p1")).toEqual([{ question: "ok", expectTool: "list_areas", savedAt: 1 }]);
  localStorage.setItem(key, "{not json");
  expect(loadQuestions("p1")).toEqual([]);
  localStorage.setItem(key, JSON.stringify({ v: 2, questions: [] }));
  expect(loadQuestions("p1")).toEqual([]);
});

test("blocked storage doesn't crash: reading is empty, saving is false", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("SecurityError");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceeded");
  });
  expect(loadQuestions("p1")).toEqual([]);
  expect(saveQuestion("p1", history, 0, 1)).toBe(false);
  expect(countQuestions("p1")).toBe(0);
});

test("clearQuestions only empties the project's list; an empty project ID does nothing", () => {
  saveQuestion("p1", history, 0, 1);
  saveQuestion("p2", history, 0, 1);
  clearQuestions("p1");
  expect(countQuestions("p1")).toBe(0);
  expect(countQuestions("p2")).toBe(1);
  expect(saveQuestion("", history, 0, 1)).toBe(false);
});

test("never saved in sessionStorage", () => {
  saveQuestion("p1", history, 0, 1);
  expect(sessionStorage.length).toBe(0);
});

test("isToolName accepts tool names, not arbitrary text", () => {
  expect(isToolName("get_work_item")).toBe(true);
  expect(isToolName("secret <<text>>")).toBe(false);
  expect(isToolName("a".repeat(65))).toBe(false);
  expect(isToolName(5)).toBe(false);
});
