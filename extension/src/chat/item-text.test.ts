import { test, expect } from "vitest";
import { hideCardFieldLists, hideCardTextRepeats, hideCardRepeats, hideProposalRepeats } from "./item-text";

const reply = [
  "[item:3]",
  "",
  "**Title:** Filter the work item list by state",
  "**Type:** User Story",
  "- **State:** New",
  "* Iteration: Tailspin",
  "**Assigned to:** Kim",
  "",
  "The sprint is missing, so it should be planned.",
].join("\n");

test("a field list after the card for the same work item is hidden; the insight stays", () => {
  expect(hideCardFieldLists(reply, new Set([3]))).toBe("[item:3]\n\n\nThe sprint is missing, so it should be planned.");
});

test("without card data for the work item (no card shown) the list stays", () => {
  expect(hideCardFieldLists(reply, new Set([9]))).toBe(reply);
});

test("a single line that looks like a field isn't hidden (it can be a sentence)", () => {
  const text = "[item:3]\nState: it's blocked by #4.";
  expect(hideCardFieldLists(text, new Set([3]))).toBe(text);
});

test("field lists before the card, and in answers without a card, aren't touched", () => {
  const before = "**Title:** X\n**Type:** Bug\n[item:3]";
  expect(hideCardFieldLists(before, new Set([3]))).toBe(before);
  const noCard = "**Title:** X\n**Type:** Bug";
  expect(hideCardFieldLists(noCard, new Set([3]))).toBe(noCard);
});

test("lists inside a code block aren't touched", () => {
  const text = "[item:3]\n```\nTitle: X\nType: Y\n```";
  expect(hideCardFieldLists(text, new Set([3]))).toBe(text);
});

// --- Sections that repeat the card's description, AC and repro steps ---

const card3 = {
  id: 3,
  title: "Filter the work item list by state",
  type: "User Story",
  state: "New",
  tags: [],
  missing: [],
  description: "As a user I want to filter the work item list by state so that I quickly find what to work on.",
  descriptionTruncated: false,
  acceptanceCriteria: "• There is a filter for state\n• The list updates right away\n• The choice is kept between visits",
  acceptanceCriteriaTruncated: false,
};
const items = new Map<number, unknown>([[3, card3]]);

test("Description and Acceptance criteria that repeat the card are hidden; the insight stays", () => {
  const text = [
    "[item:3]",
    "",
    "**Description:** As a user I want to filter the work item list by state so that I quickly find what to work on.",
    "",
    "**Acceptance criteria:**",
    "- There is a filter for state",
    "- The list updates right away",
    "- The choice is kept between visits",
    "",
    "The sprint is missing, so it should be planned.",
  ].join("\n");
  expect(hideCardTextRepeats(text, items, true)).toBe("[item:3]\n\n\n\nThe sprint is missing, so it should be planned.");
});

test("a heading and a list with a blank line between, a ### heading, and a plain label are hidden too", () => {
  const text = "[item:3]\n### Acceptance criteria\n\n1. There is a filter for state\n2. The list updates right away\n3. The choice is kept between visits\n\nDone.";
  expect(hideCardTextRepeats(text, items, true)).toBe("[item:3]\n\nDone.");
  const plain = "[item:3]\nDescription: as a user I want to filter the work item list by state, so that I quickly find what to work on\nDone.";
  expect(hideCardTextRepeats(plain, items, true)).toBe("[item:3]\nDone.");
});

test("sections with new content, before the card, without card data or in code blocks stay", () => {
  const fresh = "[item:3]\n**Acceptance criteria:**\n- The export must work in Excel\n- The response time is under a second";
  expect(hideCardTextRepeats(fresh, items, true)).toBe(fresh);
  const before = "**Description:** As a user I want to filter the work item list by state so that I quickly find what to work on.\n[item:3]";
  expect(hideCardTextRepeats(before, items, true)).toBe(before);
  const other = "[item:9]\n**Description:** As a user I want to filter the work item list by state so that I quickly find what to work on.";
  expect(hideCardTextRepeats(other, items, true)).toBe(other);
  const fenced = "[item:3]\n```\nDescription: As a user I want to filter the work item list by state so that I quickly find what to work on.\n```";
  expect(hideCardTextRepeats(fenced, items, true)).toBe(fenced);
});

test("the card lacks the field (e.g. repro steps) → the section stays", () => {
  const text = "[item:3]\n**Repro steps:**\n- There is a filter for state";
  expect(hideCardTextRepeats(text, items, true)).toBe(text);
});

test("truncated text in the card: a section that starts like the card's text is hidden even if it continues", () => {
  const cut = new Map<number, unknown>([[3, { ...card3, description: "As a user I want to filter the work item list", descriptionTruncated: true }]]);
  const text = "[item:3]\n**Description:** As a user I want to filter the work item list by state so that I quickly find what to work on.\n\nDone.";
  expect(hideCardTextRepeats(text, cut, true)).toBe("[item:3]\n\nDone.");
});

test("while streaming, a label without content and a started repeat are hidden", () => {
  expect(hideCardTextRepeats("[item:3]\n**Acceptance criteria:**", items, false)).toBe("[item:3]");
  expect(hideCardTextRepeats("[item:3]\n**Description:** As a user I want to fil", items, false)).toBe("[item:3]");
  // Finished answer: a lone label stays.
  expect(hideCardTextRepeats("[item:3]\n**Acceptance criteria:**", items, true)).toBe("[item:3]\n**Acceptance criteria:**");
});

test("card data without the text (or no card data) hides nothing; hideCardRepeats takes card data and runs both", () => {
  const text = "[item:3]\n**Description:** As a user I want to filter the work item list by state so that I quickly find what to work on.";
  expect(hideCardTextRepeats(text, new Map([[3, { id: 3, description: 5 }]]), true)).toBe(text);
  expect(hideCardRepeats(`${reply}\n${text}`, items, new Map(), true)).toBe("[item:3]\n\n\nThe sprint is missing, so it should be planned.\n[item:3]");
});

// --- Field suggestions: the text doesn't repeat the proposal card ---

const PROPOSAL =
  "- Given the report is empty\n- When the user chooses Export\n- Then the message \"Nothing to export\" is shown\n\n" +
  "- Given the export service doesn't respond\n- When the user chooses Export\n- Then an error is shown and nothing is downloaded";

test("the live example: the list that repeats the suggestion is hidden, with the intro; diagnosis and closing stay", () => {
  const text = [
    "The criteria only describe the happy path.",
    "",
    "The gap has been addressed by suggesting the following error cases:",
    "- Given the report is empty",
    "- When the user chooses Export",
    "- Then the message \"Nothing to export\" is shown.",
    "- **Given** the export service doesn't respond, when the user chooses Export",
    "",
    "The suggestion is shown and must be approved before the change is made.",
  ].join("\n");
  expect(hideProposalRepeats(text, [PROPOSAL], true)).toBe(
    "The criteria only describe the happy path.\n\n\nThe suggestion is shown and must be approved before the change is made.",
  );
});

test("Given/When/Then lines without a list marker are hidden; a list with new content and the intro before it stay", () => {
  const text = "Suggestion:\n- Given the report is empty\n- Also check the permission for the export\n\nGiven the export service doesn't respond";
  expect(hideProposalRepeats(text, [PROPOSAL], true)).toBe("Suggestion:\n- Also check the permission for the export\n");
});

test("ordinary sentences, short suggestions (title, tag) and code blocks aren't hidden", () => {
  const text = "The report is empty when the export doesn't respond, so the user gets an error.\n```\n- Given the report is empty\n```";
  expect(hideProposalRepeats(text, [PROPOSAL], true)).toBe(text);
  expect(hideProposalRepeats("- Prio\n- UX", ["UX", "Prio"], true)).toBe("- Prio\n- UX");
  expect(hideProposalRepeats("- a b c", [], true)).toBe("- a b c");
});

test("while streaming, a started item that could become a repeat is hidden", () => {
  expect(hideProposalRepeats("Diagnosis.\n- Given the rep", [PROPOSAL], false)).toBe("Diagnosis.");
  expect(hideProposalRepeats("Diagnosis.\n- A completely different topic", [PROPOSAL], false)).toBe("Diagnosis.\n- A completely different topic");
});

test("hideCardRepeats takes the suggestions' values (optional) and runs that hiding first", () => {
  expect(hideCardRepeats("Diagnosis.\n- Given the report is empty", new Map(), new Map(), true, [{ newValue: PROPOSAL }])).toBe("Diagnosis.");
  expect(hideCardRepeats("Diagnosis.\n- Given the report is empty", new Map(), new Map(), true)).toBe("Diagnosis.\n- Given the report is empty");
});
