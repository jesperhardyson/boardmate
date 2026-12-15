import { test, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { ChatPanel } from "./ChatPanel";
import { chatStore } from "./chat-persistence";
import type { SseChunk } from "@boardmate/shared";
import { t } from "../i18n/en-chat-lazy";
import { MAX_RECALL, recallKey } from "./recall";

// Phase D: ↑ in the composer recalls earlier messages (per project, the last 50, in sessionStorage like the chat).

beforeEach(() => sessionStorage.clear());

async function* run(): AsyncIterable<SseChunk> {
  yield { type: "delta", text: "ok" };
  yield { type: "done" };
}
const box = () => screen.getByPlaceholderText(t("chat.placeholder")) as HTMLTextAreaElement;
async function say(text: string) {
  fireEvent.input(box(), { target: { value: text } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(screen.queryByTestId("chat-sending")).toBeNull());
}
const key = (k: string, at?: number) => {
  if (at !== undefined) box().setSelectionRange(at, at);
  fireEvent.keyDown(box(), { key: k });
};

test("↑ in an empty composer recalls the latest message, again the one before; ↓ goes forward and back to the draft", async () => {
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="pr" />);
  await say("first question");
  await say("second question");
  key("ArrowUp");
  expect(box().value).toBe("second question");
  key("ArrowUp", 0);
  expect(box().value).toBe("first question");
  key("ArrowUp", 0);
  expect(box().value).toBe("first question");
  key("ArrowDown", 0);
  expect(box().value).toBe("second question");
  key("ArrowDown", 0);
  expect(box().value).toBe("");
});

test("with a draft: ↑ at the start recalls, and ↓ past the newest brings the draft back", async () => {
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="pr" />);
  await say("earlier");
  fireEvent.input(box(), { target: { value: "half-written" } });
  key("ArrowUp", 0);
  expect(box().value).toBe("earlier");
  key("ArrowDown", 0);
  expect(box().value).toBe("half-written");
});

test("↑ inside the text (caret not at the start) is normal editing: nothing is recalled", async () => {
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="pr" />);
  await say("earlier");
  fireEvent.input(box(), { target: { value: "line one\nline two" } });
  key("ArrowUp", 12);
  expect(box().value).toBe("line one\nline two");
});

test("an open # suggestion list keeps its arrows: nothing is recalled", async () => {
  const suggestWorkItems = vi.fn(async () => [{ id: 7, title: "Seven", type: "Task", state: "New" }]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="pr" suggestWorkItems={suggestWorkItems} />);
  await say("earlier");
  fireEvent.input(box(), { target: { value: "#se" } });
  await screen.findByRole("option", { name: /#7 Seven/ });
  // Even with the caret moved to the start, the open list takes the arrows.
  key("ArrowUp", 0);
  expect(box().value).toBe("#se");
  expect(screen.getByRole("listbox")).toBeTruthy();
});

test("the list is per project, the last 50, and survives a new conversation; broken storage never breaks the chat", async () => {
  const { unmount } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="pr" />);
  await say("in project pr");
  fireEvent.click(screen.getByText(t("chat.newConversation")));
  key("ArrowUp");
  expect(box().value).toBe("in project pr");
  unmount();
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="other" />);
  key("ArrowUp");
  expect(box().value).toBe("");
  sessionStorage.setItem(recallKey("other"), JSON.stringify(Array.from({ length: 60 }, (_, i) => `m${i}`)));
  key("ArrowUp");
  expect(box().value).toBe("m59");
  for (let i = 0; i < MAX_RECALL + 5; i++) key("ArrowUp", 0);
  expect(box().value).toBe(`m${60 - MAX_RECALL}`);
  sessionStorage.setItem(recallKey("other"), "{not json");
  fireEvent.input(box(), { target: { value: "" } });
  key("ArrowUp");
  expect(box().value).toBe("");
});

test("↑ does nothing while composing (IME) or with Cmd/Ctrl/Alt held", async () => {
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="pr" />);
  await say("earlier");
  for (const extra of [{ isComposing: true }, { keyCode: 229 }, { metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
    fireEvent.keyDown(box(), { key: "ArrowUp", ...extra });
    expect(box().value).toBe("");
  }
});

test("Enter while composing (IME) neither sends nor picks from the # list", async () => {
  const runSpy = vi.fn(run);
  const suggestWorkItems = vi.fn(async () => [{ id: 7, title: "Seven", type: "Task", state: "New" }]);
  render(<ChatPanel store={chatStore} run={runSpy} onApproveProposal={vi.fn()} projectId="pr" suggestWorkItems={suggestWorkItems} />);
  fireEvent.input(box(), { target: { value: "#se" } });
  await screen.findByRole("option", { name: /#7 Seven/ });
  for (const extra of [{ isComposing: true }, { keyCode: 229 }]) {
    fireEvent.keyDown(box(), { key: "Enter", ...extra });
    fireEvent.keyDown(box(), { key: "Tab", ...extra });
    expect(box().value).toBe("#se");
  }
  fireEvent.input(box(), { target: { value: "hello" } });
  for (const extra of [{ isComposing: true }, { keyCode: 229 }]) fireEvent.keyDown(box(), { key: "Enter", ...extra });
  expect(runSpy).not.toHaveBeenCalled();
  expect(box().value).toBe("hello");
});
