import { expect, test } from "vitest";
import { checkQuestionCard, formatAnswers, MAX_QUESTIONS } from "./ask-user";

const q = (over: Record<string, unknown> = {}) => ({
  title: "Which type should the children be?",
  kind: "single",
  options: [{ label: "Tasks", sub: "Work for developers" }, { label: "User Stories" }],
  ...over,
});

test("a valid card: 1–3 questions of 2–4 options, only known fields, trimmed", () => {
  const card = checkQuestionCard({ questions: [q({ hint: " From the team's types. ", extra: 1 }), q({ kind: "multi" })] });
  expect(card).toEqual({
    questions: [
      { title: "Which type should the children be?", hint: "From the team's types.", kind: "single", options: [{ label: "Tasks", sub: "Work for developers" }, { label: "User Stories" }] },
      { title: "Which type should the children be?", kind: "multi", options: [{ label: "Tasks", sub: "Work for developers" }, { label: "User Stories" }] },
    ],
  });
});

test("out of bounds or malformed is refused", () => {
  const bad = [
    null,
    { questions: [] },
    { questions: Array.from({ length: MAX_QUESTIONS + 1 }, () => q()) },
    { questions: [q({ title: "" })] },
    { questions: [q({ title: "x".repeat(121) })] },
    { questions: [q({ hint: "x".repeat(161) })] },
    { questions: [q({ kind: "free" })] },
    { questions: [q({ options: [{ label: "Only one" }] })] },
    { questions: [q({ options: Array.from({ length: 5 }, (_, i) => ({ label: `O${i}` })) })] },
    { questions: [q({ options: [{ label: "x".repeat(61) }, { label: "b" }] })] },
    { questions: [q({ options: [{ label: "a", sub: "x".repeat(81) }, { label: "b" }] })] },
    { questions: [q({ options: [{ label: "Same" }, { label: "same" }] })] },
    { questions: [q({ options: [{ label: "a" }, { label: 2 }] })] },
    { questions: [q({ title: "Line\nbreak" })] },
  ];
  for (const b of bad) expect(checkQuestionCard(b), JSON.stringify(b)).toBeNull();
});

test("the model's own 'Other' option is dropped (the UI always adds it); a question left with one option is refused", () => {
  expect(checkQuestionCard({ questions: [q({ options: [{ label: "Tasks" }, { label: "Bugs" }, { label: "Other" }] })] })?.questions[0].options).toEqual([
    { label: "Tasks" },
    { label: "Bugs" },
  ]);
  expect(checkQuestionCard({ questions: [q({ options: [{ label: "Tasks" }, { label: "other" }] })] })).toBeNull();
});

test("the answers as one readable message; a skipped question lets the assistant decide", () => {
  const card = checkQuestionCard({ questions: [q(), q({ title: "Which sprint?" }), q({ title: "What should they cover?", kind: "multi" })] })!;
  expect(formatAnswers(card, [["Tasks"], null, ["App", "Backend"]])).toBe(
    "Answers:\n1. Which type should the children be? Tasks\n2. Which sprint? Skipped — you decide.\n3. What should they cover? App, Backend",
  );
});
