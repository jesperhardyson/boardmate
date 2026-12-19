import { expect, test } from "vitest";
import { compactTrace, windowHistory } from "./history-window";

test("a turn the client marked as a trace is compacted whatever its language", () => {
  expect(compactTrace({ role: "assistant", content: "Skapade #12 Inloggning.", trace: true })).toBe("Skapade #12 Inloggning.");
  // Unmarked text in another language is an ordinary answer.
  expect(compactTrace({ role: "assistant", content: "Skapade #12 Inloggning." })).toBeNull();
  // A user turn is never a trace.
  expect(compactTrace({ role: "user", content: "Skapade #12.", trace: true })).toBeNull();
  // Older clients send no mark: the English lines are still recognized.
  expect(compactTrace({ role: "assistant", content: "Created #12 Login." })).toBe("Created #12.");
});

test("marked traces in a row become one line when the history doesn't fit", () => {
  const a = "Ändrade State på #1 till Klar.";
  const b = "Ändrade State på #2 till Klar.";
  const history = [
    { role: "user" as const, content: "Gör det" },
    { role: "assistant" as const, content: a, trace: true },
    { role: "assistant" as const, content: b, trace: true },
    { role: "user" as const, content: "Tack" },
  ];
  // Room for the two lines joined by a space, not for them as two turns (a blank line between).
  const { turns } = windowHistory(history, { maxTurns: 10, maxChars: "Gör det".length + a.length + 1 + b.length });
  expect(turns.map((t) => t.content)).toEqual(["Gör det", `${a} ${b}`, "Tack"]);
});
