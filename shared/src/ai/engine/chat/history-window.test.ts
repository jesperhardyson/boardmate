import { expect, test } from "vitest";
import { compactTrace, windowHistory } from "./history-window";

test("a turn the client marked as a trace is compacted whatever its language", () => {
  expect(compactTrace({ role: "assistant", content: "Made (sv) #12 Login.", trace: true })).toBe("Made (sv) #12 Login.");
  // Unmarked text in another language is an ordinary answer.
  expect(compactTrace({ role: "assistant", content: "Made (sv) #12 Login." })).toBeNull();
  // A user turn is never a trace.
  expect(compactTrace({ role: "user", content: "Made (sv) #12.", trace: true })).toBeNull();
  // Older clients send no mark: the English lines are still recognized.
  expect(compactTrace({ role: "assistant", content: "Created #12 Login." })).toBe("Created #12.");
});

test("marked traces in a row become one line when the history doesn't fit", () => {
  const a = "State (sv) of #1 is Done.";
  const b = "State (sv) of #2 is Done.";
  const history = [
    { role: "user" as const, content: "Do it" },
    { role: "assistant" as const, content: a, trace: true },
    { role: "assistant" as const, content: b, trace: true },
    { role: "user" as const, content: "Thanks" },
  ];
  // Room for the two lines joined by a space, not for them as two turns (a blank line between).
  const { turns } = windowHistory(history, { maxTurns: 10, maxChars: "Do it".length + a.length + 1 + b.length });
  expect(turns.map((t) => t.content)).toEqual(["Do it", `${a} ${b}`, "Thanks"]);
});
