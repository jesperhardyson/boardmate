import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import type { ChatTurn, SseChunk } from "@boardmate/shared";
import { ChatPanel } from "./ChatPanel";
import { chatStore } from "./chat-persistence";
import { t } from "../i18n/en-chat-lazy";

// Counts how often the answers' repeat hiding runs (the real function still does the work).
const calls = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock("./item-text", async (orig) => {
  const m = await orig<typeof import("./item-text")>();
  return {
    ...m,
    hideCardRepeats: (text: string, ...rest: unknown[]) => {
      calls.texts.push(text);
      return (m.hideCardRepeats as (...a: unknown[]) => string)(text, ...rest);
    },
  };
});

/** Each run is its own stream; `push` feeds the latest one, `finish` ends it. */
function gated() {
  let queue: SseChunk[] = [];
  let wake: (() => void) | null = null;
  let done = false;
  async function* run(): AsyncIterable<SseChunk> {
    queue = [];
    done = false;
    while (true) {
      while (queue.length) yield queue.shift()!;
      if (done) return;
      await new Promise<void>((r) => (wake = r));
      wake = null;
    }
  }
  return {
    run,
    push: (c: SseChunk) => {
      queue.push(c);
      wake?.();
    },
    finish: () => {
      done = true;
      wake?.();
    },
  };
}

test("streaming a new answer doesn't redo the repeat hiding of earlier, finished answers on every delta", async () => {
  const g = gated();
  render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "first" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  g.push({ type: "item", item: { id: 12, title: "Export", type: "Task", state: "New", tags: [], missing: [] } } as SseChunk);
  g.push({ type: "delta", text: "Earlier answer" });
  await screen.findByText(/Earlier answer/);
  // The lazy part is there (the earlier answer went through it).
  await waitFor(() => expect(calls.texts).toContain("Earlier answer"));
  g.finish();
  await waitFor(() => expect(screen.queryByTestId("chat-sending")).toBeNull());

  calls.texts.length = 0;
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "second" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByTestId("chat-sending");
  g.push({ type: "delta", text: "Second " });
  await screen.findByText(/Second/);
  for (const piece of ["a", "b", "c", "d"]) {
    g.push({ type: "delta", text: piece });
    await screen.findByText(new RegExp(`Second a${"bcd".slice(0, "abcd".indexOf(piece))}`));
  }
  expect(calls.texts.filter((x) => x === "Earlier answer").length).toBeLessThanOrEqual(1);
});
