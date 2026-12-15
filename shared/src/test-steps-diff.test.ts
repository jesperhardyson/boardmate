import { test, expect } from "vitest";
import { parseSteps, serializeSteps, type ParsedSteps, type StepItem } from "./test-steps";
import { STEP_LIMITS, applyChoices, stepRows, validateSuggestion } from "./test-steps-diff";

const LIVE =
  '<steps id="0" last="6"><compref id="2" ref="61"></compref><step id="3" type="ActionStep"><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;Go to stores&lt;/p&gt;&lt;/div&gt;</parameterizedString><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;&lt;/p&gt;&lt;/div&gt;</parameterizedString><description /></step><step id="4" type="ValidateStep"><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;Select the store @store&lt;/p&gt;&lt;/div&gt;</parameterizedString><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;The store is marked as chosen.&lt;/p&gt;&lt;/div&gt;</parameterizedString><description /></step></steps>';
const base = (): ParsedSteps => parseSteps(LIVE)!;
const EMPTY: ParsedSteps = { last: 0, items: [] };

function ok(b: ParsedSteps, answer: unknown): StepItem[] {
  const r = validateSuggestion(b, answer, STEP_LIMITS);
  if ("error" in r) throw new Error(r.error);
  return r.items;
}

test("write mode: every entry is a new step; expected is optional; texts are trimmed", () => {
  const items = ok(EMPTY, { steps: [{ action: " Sign in ", expected: "" }, { action: "Order", expected: "Shows Being prepared" }, { action: "Open" }] });
  expect(items).toEqual([
    { kind: "step", id: 0, action: "Sign in", expected: "" },
    { kind: "step", id: 0, action: "Order", expected: "Shows Being prepared" },
    { kind: "step", id: 0, action: "Open", expected: "" },
  ]);
});

test("an id that is not an original item is a new step", () => {
  expect(ok(EMPTY, { steps: [{ id: 1, action: "a" }] })).toEqual([{ kind: "step", id: 0, action: "a", expected: "" }]);
});

test("improve mode: originals by id (reworded), shared kept as is, new steps anywhere", () => {
  const b = base();
  const items = ok(b, {
    steps: [
      { id: 2, action: "ignored text" },
      { id: 3, action: "Open Choose store", expected: "The list opens" },
      { action: "New in between", expected: "" },
      { id: 4, action: "Select the store @store", expected: "The store is marked as chosen." },
      { id: null, action: "Last", expected: "Done" },
    ],
  });
  expect(items[0]).toBe(b.items[0]);
  expect(items.slice(1)).toEqual([
    { kind: "step", id: 3, action: "Open Choose store", expected: "The list opens" },
    { kind: "step", id: 0, action: "New in between", expected: "" },
    { kind: "step", id: 4, action: "Select the store @store", expected: "The store is marked as chosen." },
    { kind: "step", id: 0, action: "Last", expected: "Done" },
  ]);
});

test("a reworded step that loses a @parameter reverts to the original", () => {
  const b = base();
  const items = ok(b, { steps: [{ id: 2 }, { id: 3, action: "Go" }, { id: 4, action: "Select the store", expected: "Chosen" }] });
  expect(items[2]).toBe(b.items[2]);
  // Moving the parameter to the expected result keeps it.
  const moved = ok(b, { steps: [{ id: 2 }, { id: 3, action: "Go" }, { id: 4, action: "Select a store", expected: "@store is chosen" }] });
  expect(moved[2]).toMatchObject({ action: "Select a store", expected: "@store is chosen" });
});

test("a reworded step with an empty or too long action reverts; such a new step is dropped", () => {
  const b = base();
  const long = "x".repeat(STEP_LIMITS.maxText + 1);
  const items = ok(b, { steps: [{ id: 2 }, { id: 3, action: "  " }, { action: "" }, { action: long }, { action: "ok", expected: long }, { id: 4, expected: "x" }] });
  expect(items.map((i) => (i.kind === "step" ? i.action : "shared"))).toEqual(["shared", "Go to stores", "Select the store @store"]);
});

test("a missing, duplicated or reordered original never fails the answer: originals keep their order, missing ones come back unchanged", () => {
  const b = base();
  const label = (items: StepItem[]) => items.map((i) => (i.kind === "step" ? i.action : "shared"));
  // Step 4 left out: it comes back as it was.
  expect(label(ok(b, { steps: [{ id: 2 }, { id: 3, action: "a" }] }))).toEqual(["shared", "a", "Select the store @store"]);
  // Step 3 twice: the first wording counts.
  expect(label(ok(b, { steps: [{ id: 2 }, { id: 3, action: "a" }, { id: 3, action: "b" }, { id: 4, action: "Select @store" }] }))).toEqual(["shared", "a", "Select @store"]);
  // Reordered: the originals stay in their order, with their new wording; a new step follows the original before it.
  expect(label(ok(b, { steps: [{ id: 3, action: "a" }, { action: "new after 3" }, { id: 2 }, { id: 4, action: "Select @store" }] }))).toEqual([
    "shared",
    "a",
    "new after 3",
    "Select @store",
  ]);
  // A new step before any original goes first.
  expect(label(ok(b, { steps: [{ action: "first" }, { id: 2 }, { id: 3 }, { id: 4 }] }))[0]).toBe("first");
});

test("a malformed answer or too many steps is an error", () => {
  for (const bad of [null, "x", {}, { steps: "x" }, { steps: [] }, { steps: [1] }, { steps: [{ action: 3 }] }]) {
    expect(validateSuggestion(EMPTY, bad, STEP_LIMITS), JSON.stringify(bad)).toHaveProperty("error");
  }
  const many = { steps: Array.from({ length: STEP_LIMITS.maxNew + 1 }, (_, i) => ({ action: `s${i}` })) };
  expect(validateSuggestion(EMPTY, many, STEP_LIMITS)).toHaveProperty("error");
  // One valid step is enough.
  expect(validateSuggestion(EMPTY, { steps: [{ action: "a" }] }, STEP_LIMITS)).not.toHaveProperty("error");
});

test("stepRows marks same, changed (with the old texts), added and shared", () => {
  const b = base();
  const suggested = ok(b, {
    steps: [{ id: 2 }, { id: 3, action: "Open Choose store", expected: "The list opens" }, { id: 4, action: "Select the store @store", expected: "The store is marked as chosen." }, { action: "New" }],
  });
  expect(stepRows(b, suggested).map((r) => [r.status, r.old ?? null])).toEqual([
    ["shared", null],
    ["changed", { action: "Go to stores", expected: "" }],
    ["same", null],
    ["added", null],
  ]);
});

test("applyChoices: a rejected change reverts, a rejected new step is dropped, the rest stays", () => {
  const b = base();
  const suggested = ok(b, {
    steps: [{ id: 2 }, { id: 3, action: "Open Choose store", expected: "The list opens" }, { action: "New A" }, { id: 4, action: "Select the store @store", expected: "Chosen" }, { action: "New B" }],
  });
  const final = applyChoices(b, suggested, new Set([1, 4]));
  expect(final).toEqual([b.items[0], b.items[1], suggested[2], suggested[3]]);
  // Rejecting everything gives back the original, byte for byte.
  expect(serializeSteps(b, applyChoices(b, suggested, new Set([1, 2, 3, 4])))).toBe(LIVE);
});

test("a long test case can be improved: the cap is on new steps, not on the originals that come back", () => {
  const items: StepItem[] = Array.from({ length: 45 }, (_, i) => ({ kind: "step", id: i + 2, action: `Step ${i}`, expected: "" }));
  const long: ParsedSteps = { last: 46, items };
  const answer = { steps: [...items.map((it) => ({ id: it.id, action: (it as { action: string }).action })), { action: "One more" }] };
  const r = validateSuggestion(long, answer, STEP_LIMITS);
  expect(r).not.toHaveProperty("error");
  expect((r as { items: StepItem[] }).items).toHaveLength(46);
});

test("a step with rich content (an image, a link, bold) is never reworded: it comes back as the original", () => {
  const rich =
    '<steps id="0" last="2"><step id="2" type="ActionStep"><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;Compare with &lt;img src="https://x/shot.png" /&gt;&lt;/p&gt;&lt;/div&gt;</parameterizedString><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;&lt;/p&gt;&lt;/div&gt;</parameterizedString><description /></step></steps>';
  const b = parseSteps(rich)!;
  expect(b.items[0]).toMatchObject({ kind: "step", rich: true });
  const r = validateSuggestion(b, { steps: [{ id: 2, action: "Compare with the screenshot" }] }, STEP_LIMITS) as { items: StepItem[] };
  expect(r.items[0]).toBe(b.items[0]);
});
