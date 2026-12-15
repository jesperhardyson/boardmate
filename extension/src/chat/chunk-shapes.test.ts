import { test, expect } from "vitest";
import { checkWorkItemCard, MAX_CARD_TEXT, MAX_TITLE_LENGTH } from "@boardmate/shared";
import { isItemShape, parseSource } from "./chunk-shapes";

test("isItemShape: a work item card with all fields at their caps (three long texts) fits", () => {
  // Line breaks become two characters in JSON; the text has as many as the collapsing allows.
  const text = "x\n".repeat(MAX_CARD_TEXT / 2);
  const card = {
    id: 999_999_999,
    title: "t".repeat(MAX_TITLE_LENGTH),
    type: "t".repeat(128),
    state: "s".repeat(128),
    iterationPath: "i".repeat(1000),
    areaPath: "a".repeat(1000),
    assignedTo: "p".repeat(256),
    priority: 99,
    parentId: 999_999_999,
    changedDate: "d".repeat(40),
    tags: Array.from({ length: 20 }, () => "g".repeat(100)),
    description: text,
    descriptionTruncated: true,
    acceptanceCriteria: text,
    acceptanceCriteriaTruncated: true,
    reproSteps: text,
    reproStepsTruncated: true,
    missing: ["assignee", "sprint"],
  };
  expect(checkWorkItemCard(card)).not.toBeNull();
  expect(isItemShape(card)).toBe(true);
  expect(isItemShape({ ...card, extra: "x".repeat(9000) })).toBe(false);
});

test("parseSource: detail (heading or path) comes along as text; a malformed detail is dropped but the source is kept", () => {
  const base = { key: "s00000001", kind: "msdocs", title: "T", url: "https://learn.microsoft.com/x" };
  expect(parseSource({ ...base, detail: "Add iterations" })).toEqual({ ...base, detail: "Add iterations" });
  expect(parseSource({ ...base, detail: 42 })).toEqual(base);
  expect(parseSource({ ...base, extra: "x" })).toEqual(base);
  expect(parseSource({ ...base, kind: "web" })).toBeNull();
});
