import { test, expect } from "vitest";
import { anonymizeAll, buildExport, exportFileName, isFollowUp, type ExportRow } from "./export";
import type { SavedQuestion } from "../chat/test-questions";

const day = Date.UTC(2026, 9, 21, 12);

test("anonymizeAll: # numbers are numbered stably in export order, also in the history", () => {
  const saved: SavedQuestion[] = [
    { question: "What does #123 say?", expectTool: "get_work_item", savedAt: day },
    {
      question: "Link #456 to #123",
      expectTool: "propose_link",
      savedAt: day,
      history: [
        { role: "user", content: "Show #456" },
        { role: "assistant", content: "#456 is a bug." },
      ],
    },
  ];
  const rows = anonymizeAll(saved);
  expect(rows.map((r) => r.question)).toEqual(["What does #1 say?", "Link #2 to #1"]);
  expect(rows[1].history).toEqual([
    { role: "user", content: "Show #2" },
    { role: "assistant", content: "#2 is a bug." },
  ]);
  expect(rows.map((r) => r.anonymized)).toEqual([true, true]);
});

test("anonymizeAll: @name becomes @person (first and last name too), @me stays", () => {
  const rows = anonymizeAll([
    { question: "Assign #7 to @Anna Andersson and ask @bjorn.k", expectTool: "find_person", savedAt: day },
    { question: "Show work items for @me", expectTool: "search_work_items", savedAt: day },
  ]);
  expect(rows[0].question).toBe("Assign #1 to @person and ask @person");
  expect(rows[1].question).toBe("Show work items for @me");
  expect(rows[1].anonymized).toBe(false);
});

test("anonymizeAll keeps the original for undo, and the history is unchecked by default", () => {
  const saved: SavedQuestion = { question: "Show #9", expectTool: "get_work_item", savedAt: day };
  const [row] = anonymizeAll([saved]);
  expect(row.original).toEqual(saved);
  expect(row.includeHistory).toBe(false);
});

test("isFollowUp: follow-up questions are flagged, standalone questions aren't", () => {
  expect(isFollowUp("and who owns it?")).toBe(true);
  expect(isFollowUp("But which children does it have?")).toBe(true);
  expect(isFollowUp("Who is assigned to him?")).toBe(true);
  expect(isFollowUp("Same thing for the next sprint")).toBe(true);
  expect(isFollowUp("What does #5 say?")).toBe(false);
  expect(isFollowUp("Which bugs are there about login?")).toBe(false);
  // A pronoun but with a work item number: standalone.
  expect(isFollowUp("Who owns it, #5?")).toBe(false);
});

test("buildExport: the questions.json format with the date in note; history only when included", () => {
  const rows: ExportRow[] = anonymizeAll([
    { question: "What does #12 say?", expectTool: "get_work_item", savedAt: day },
    {
      question: "and who owns it?",
      expectTool: null,
      savedAt: day,
      history: [
        { role: "user", content: "Show #12" },
        { role: "assistant", content: "Bug." },
      ],
    },
  ]);
  expect(buildExport(rows)).toEqual([
    { question: "What does #1 say?", expectTool: "get_work_item", note: "real question, saved 2026-10-21" },
    { question: "and who owns it?", expectTool: null, note: "real question, saved 2026-10-21" },
  ]);
  rows[1].includeHistory = true;
  expect(buildExport(rows)[1]).toEqual({
    question: "and who owns it?",
    expectTool: null,
    history: [
      { role: "user", content: "Show #1" },
      { role: "assistant", content: "Bug." },
    ],
    note: "real question, saved 2026-10-21",
  });
});

test("buildExport skips empty questions (the user deleted the text)", () => {
  const rows = anonymizeAll([{ question: "x", expectTool: null, savedAt: day }]);
  rows[0].question = "   ";
  expect(buildExport(rows)).toEqual([]);
});

test("anonymizeAll: email addresses are replaced entirely (not just the part after @)", () => {
  const [row] = anonymizeAll([
    { question: "Ask anna.andersson@example.com and @Bjorn about #4", expectTool: null, savedAt: day },
  ]);
  expect(row.question).toBe("Ask person@example.com and @person about #1");
});

test("isFollowUp: 'it' in the middle of a standalone question doesn't warn, at the end it does", () => {
  expect(isFollowUp("Is it blocking anything in the current sprint?")).toBe(false);
  expect(isFollowUp("Show the same type of work items in the Web area")).toBe(false);
  expect(isFollowUp("Who owns it?")).toBe(true);
});

test("anonymizeAll gives each row a stable id", () => {
  const rows = anonymizeAll([
    { question: "a", expectTool: null, savedAt: day },
    { question: "b", expectTool: null, savedAt: day },
  ]);
  expect(new Set(rows.map((r) => r.id)).size).toBe(2);
});

test("exportFileName has the date", () => {
  expect(exportFileName(day)).toBe("test-questions-2026-10-21.json");
});
