import { test, expect } from "vitest";
import { hideListCardRepeats } from "./list-dedupe";

const card = {
  kind: "wi-list",
  key: "k1a2b3c",
  total: 3,
  items: [
    { id: 3, title: "Filter the work item list by state", type: "User Story", state: "New", assignedTo: "Kim Ek" },
    { id: 19, title: "Notification on assigned work item", type: "Test Case", state: "Active" },
    { id: 21, title: "Export to Excel", type: "Bug", state: "Closed" },
  ],
};
const cards = new Map([["k1a2b3c", { raw: card }]]);
const hide = (text: string, complete = true) => hideListCardRepeats(text, cards, complete);

test("a list that only repeats the card's rows is hidden, with the intro ending in a colon", () => {
  const text = [
    "[card:k1a2b3c]",
    "Here are your open work items:",
    "- #3 — User Story: Filter the work item list by state",
    "- #19 — Test Case: Notification on assigned work item",
    "- **#21** (Bug, State: Closed) – Export to Excel",
    "",
    "Two of them have no sprint.",
  ].join("\n");
  expect(hide(text)).toBe("[card:k1a2b3c]\n\nTwo of them have no sprint.");
});

test("numbered lists, assigned to and loose lists with blank lines are hidden too", () => {
  const text = "[card:k1a2b3c]\n\n1. #3 Filter the work item list by state (New, assigned to Kim Ek)\n\n2. #19: Notification on assigned work item · Active";
  expect(hide(text)).toBe("[card:k1a2b3c]\n");
});

test("an item with more content, an ID outside the card or without an ID stays; the rest is hidden", () => {
  const text = [
    "[card:k1a2b3c]",
    "Worth noting:",
    "- #3 Filter the work item list by state",
    "- #19 is blocked by #40",
    "- #77 Another work item",
    "- Export to Excel",
    "- #21 Export to Excel",
    "  this one needs an owner",
  ].join("\n");
  expect(hide(text)).toBe(
    [
      "[card:k1a2b3c]",
      "Worth noting:",
      "- #19 is blocked by #40",
      "- #77 Another work item",
      "- Export to Excel",
      "- #21 Export to Excel",
      "  this one needs an owner",
    ].join("\n"),
  );
});

test("the intro stays when the list isn't fully hidden, and an intro without a colon is never touched", () => {
  const partial = "[card:k1a2b3c]\nHere they are:\n- #3 Filter the work item list by state\n- #19 needs review";
  expect(hide(partial)).toBe("[card:k1a2b3c]\nHere they are:\n- #19 needs review");
  const noColon = "[card:k1a2b3c]\nSome of them.\n- #3 Filter the work item list by state";
  expect(hide(noColon)).toBe("[card:k1a2b3c]\nSome of them.");
});

test("without a marker, with an unknown marker, with the marker mid-sentence or without a list card nothing is touched", () => {
  const list = "\n- #3 Filter the work item list by state";
  expect(hide(`Here:${list}`)).toBe(`Here:${list}`);
  expect(hide(`[card:kzzzzzz]${list}`)).toBe(`[card:kzzzzzz]${list}`);
  expect(hide(`See [card:k1a2b3c] below.${list}`)).toBe(`See [card:k1a2b3c] below.${list}`);
  const pr = new Map([["k1a2b3c", { raw: { kind: "pr-list", key: "k1a2b3c", heading: "PR", total: 0, prs: [] } }]]);
  expect(hideListCardRepeats(`[card:k1a2b3c]${list}`, pr, true)).toBe(`[card:k1a2b3c]${list}`);
});

test("an invalid card (not shown) hides nothing", () => {
  const bad = new Map([["k1a2b3c", { raw: { ...card, items: [{ id: 3, title: 5 }] } }]]);
  const text = "[card:k1a2b3c]\n- #3 Filter the work item list by state";
  expect(hideListCardRepeats(text, bad, true)).toBe(text);
});

test("lists in code blocks aren't touched", () => {
  const text = "[card:k1a2b3c]\n```\n- #3 Filter the work item list by state\n```";
  expect(hide(text)).toBe(text);
});

test("while streaming: a half-written last line that so far only repeats the card is hidden, other text shows", () => {
  expect(hide("[card:k1a2b3c]\nHere:\n- #3 — User Sto", false)).toBe("[card:k1a2b3c]");
  expect(hide("[card:k1a2b3c]\nHere:\n- #1", false)).toBe("[card:k1a2b3c]");
  expect(hide("[card:k1a2b3c]\n- ", false)).toBe("[card:k1a2b3c]");
  expect(hide("[card:k1a2b3c]\n- #3 is blo", false)).toBe("[card:k1a2b3c]\n- #3 is blo");
  // Finished answer: the same half line is judged as it stands.
  expect(hide("[card:k1a2b3c]\n- #3 — User Sto")).toBe("[card:k1a2b3c]\n- #3 — User Sto");
});
