import { test, expect } from "vitest";
import { checkWorkItemCard, htmlToPlainText, MAX_CARD_TEXT, type WorkItemCard } from "./work-item-card";

test("htmlToPlainText: blocks become line breaks, script/style disappear, truncated at max with truncated", () => {
  expect(htmlToPlainText("<p>One</p><p>Two</p><div>Three</div>Four<br>Five", 100)).toEqual({ text: "One\nTwo\nThree\nFour\nFive", truncated: false });
  expect(htmlToPlainText("<script>alert(1)</script><style>x{}</style>Text &amp; more", 100)).toEqual({ text: "Text & more", truncated: false });
  expect(htmlToPlainText("<ul><li>a</li><li>b</li></ul>", 100).text).toBe("• a\n• b");
  expect(htmlToPlainText("<ul><li><div>a</div></li><li> <p>b</p></li></ul>", 100).text).toBe("• a\n• b");
  const long = htmlToPlainText(`<p>${"x".repeat(50_000)}</p>`, MAX_CARD_TEXT);
  expect(long.text.length).toBe(MAX_CARD_TEXT);
  expect(long.truncated).toBe(true);
  expect(htmlToPlainText("", 10)).toEqual({ text: "", truncated: false });
});

const card: WorkItemCard = {
  id: 12,
  title: "Export report",
  type: "User Story",
  state: "Active",
  iterationPath: "P\\S1",
  areaPath: "P",
  assignedTo: "Kim Example",
  priority: 2,
  parentId: 3,
  changedDate: "2026-10-19T10:00:00Z",
  tags: ["export", "report"],
  description: "Short text",
  descriptionTruncated: false,
  missing: ["acceptance"],
};

test("checkWorkItemCard: the right shape is accepted, unknown fields are dropped", () => {
  expect(checkWorkItemCard(card)).toEqual(card);
  expect(checkWorkItemCard({ ...card, extra: "<b>" })).toEqual(card);
  expect(checkWorkItemCard({ id: 1, title: "T", type: "Task", state: "New", tags: [], missing: [] })).toEqual({
    id: 1,
    title: "T",
    type: "Task",
    state: "New",
    tags: [],
    missing: [],
  });
});

test("checkWorkItemCard: wrong types, overly long fields, too many tags or an unknown missing entry → null", () => {
  for (const bad of [
    null,
    "card",
    { ...card, id: "12" },
    { ...card, id: -1 },
    { ...card, title: 5 },
    { ...card, description: "x".repeat(MAX_CARD_TEXT + 1) },
    { ...card, title: "x".repeat(300) },
    { ...card, tags: Array.from({ length: 21 }, (_, i) => `t${i}`) },
    { ...card, tags: [1] },
    { ...card, missing: ["made-up"] },
    { ...card, priority: "high" },
    { ...card, parentId: 1.5 },
    { ...card, acceptanceCriteria: "x".repeat(MAX_CARD_TEXT + 1) },
    { ...card, acceptanceCriteria: 5 },
    { ...card, acceptanceCriteriaTruncated: "yes" },
    { ...card, reproSteps: ["step"] },
    { ...card, reproStepsTruncated: 1 },
  ]) {
    expect(checkWorkItemCard(bad), JSON.stringify(bad)?.slice(0, 60)).toBeNull();
  }
});

test("checkWorkItemCard: acceptance criteria and repro steps are included as text; older cards without them are accepted", () => {
  const withText = { ...card, acceptanceCriteria: "• One\n• Two", acceptanceCriteriaTruncated: false, reproSteps: "Step 1", reproStepsTruncated: true };
  expect(checkWorkItemCard(withText)).toEqual(withText);
  expect(checkWorkItemCard(card)).not.toHaveProperty("acceptanceCriteria");
});
