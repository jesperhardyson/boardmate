import { test, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/preact";
import { ChatPanel } from "./ChatPanel";
import type { ChatTurn, SseChunk } from "@boardmate/shared";
import { t } from "../i18n/en-chat";

// The Insights panel's chat: its own greeting and its own
// starters, its own placeholder and sending from outside (`sendRef`). Without these props the hub is unchanged.

function recording() {
  const asked: string[] = [];
  const run = vi.fn(async function* (messages: ChatTurn[]): AsyncIterable<SseChunk> {
    asked.push(messages.at(-1)!.content);
    yield { type: "delta", text: "Answer." };
    yield { type: "done" };
  });
  return { asked, run };
}

test("intro replaces the hub's welcome and starter cards when empty; the placeholder can be changed", async () => {
  const { run } = recording();
  const sendRef: { current?: (text: string) => unknown } = {};
  render(
    <ChatPanel
      run={run}
      onApproveProposal={vi.fn()}
      intro={{ greeting: 'What do you want to do with "Filter the list"?', starters: <p>custom starters</p> }}
      placeholder='Ask about "Filter the list" …'
      sendRef={sendRef}
    />,
  );
  screen.getByText('What do you want to do with "Filter the list"?');
  screen.getByText("custom starters");
  expect(screen.queryByText(t("chat.starterSprint"))).toBeNull();
  expect(document.querySelector(".chat-welcome")).toBeNull();
  screen.getByPlaceholderText('Ask about "Filter the list" …');
  // The starters disappear once the conversation has started; the greeting stays.
  void sendRef.current?.("Hi");
  await screen.findByText("Answer.");
  expect(screen.queryByText("custom starters")).toBeNull();
  screen.getByText('What do you want to do with "Filter the list"?');
});

test("sendRef sends a question from outside with the chat's normal sending", async () => {
  const { asked, run } = recording();
  const sendRef: { current?: (text: string) => unknown } = {};
  render(<ChatPanel run={run} onApproveProposal={vi.fn()} sendRef={sendRef} />);
  void sendRef.current?.("What's missing?");
  await waitFor(() => expect(asked).toEqual(["What's missing?"]));
  await screen.findByText("Answer.");
  void sendRef.current?.("And test cases?");
  await waitFor(() => expect(asked).toEqual(["What's missing?", "And test cases?"]));
});

test("without intro: the hub's welcome, starter cards and placeholder", () => {
  render(<ChatPanel run={recording().run} onApproveProposal={vi.fn()} />);
  screen.getByText(t("chat.starterSprint"));
  screen.getByText(t("chat.welcomePlain"));
  screen.getByPlaceholderText(t("chat.placeholder"));
});
