import { test, expect, vi, afterEach, afterAll } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { PanelChat, withItemChange, type PanelChatSetup } from "./PanelChat";
import type { ChatTurn, SseChunk } from "@boardmate/shared";
import type { ChatRunExtras } from "../chat/ChatPanel";

afterEach(() => sessionStorage.clear());
// Preact's hooks schedule their after-paint work with a 100 ms timer fallback that calls cancelAnimationFrame;
// let it run before jsdom is torn down, or it throws an unhandled error after the last test (flaky in CI).
afterAll(() => new Promise((r) => setTimeout(r, 150)));

function setup(over: Partial<PanelChatSetup> = {}) {
  const calls: { messages: ChatTurn[]; extras?: ChatRunExtras }[] = [];
  const run = vi.fn(async function* (messages: ChatTurn[], _signal: AbortSignal, extras?: ChatRunExtras): AsyncIterable<SseChunk> {
    calls.push({ messages, extras });
    yield { type: "delta", text: "Answer." };
    yield { type: "done" };
  });
  const s: PanelChatSetup = {
    projectId: "p1",
    workItemId: 3,
    title: "Filter the list",
    type: "User Story",
    run,
    handlers: { onApproveProposal: vi.fn(async () => null) },
    related: { parentId: 1, children: 3 },
    ...over,
  };
  return { s, calls, run };
}

test("starts from the work item, its parent and its children; empty state with the question about the title and starters", () => {
  const { s } = setup();
  render(<PanelChat setup={s} />);
  screen.getByText("Context: #3, its parent #1 and 3 children");
  screen.getByText('What do you want to do with "Filter the list"?');
  screen.getByRole("button", { name: "Break down into tasks" });
  screen.getByPlaceholderText("Ask about #3…");
});

test("without the related work items (they couldn't be read): the pill names only the work item", () => {
  const { s } = setup({ related: undefined });
  render(<PanelChat setup={s} />);
  screen.getByText("Context: #3");
});

test("several selected work items (M3): the selection goes with every question, four starter cards, their own placeholder", async () => {
  const selection = [50, 52, 54].map((id) => ({ id, title: `Item ${id}`, type: "User Story" }));
  const { s, calls } = setup({ workItemId: 50, selection });
  render(<PanelChat setup={s} />);
  screen.getByText("What do you want to know about these 3 work items?");
  screen.getByPlaceholderText("Ask about these 3 work items…");
  expect(screen.queryByText(/^Context:/)).toBeNull();
  const cards = [...document.querySelectorAll(".insp-starter-grid .insp-starter")].map((b) => b.textContent);
  expect(cards).toEqual(["Compare these 3 items", "What do they have in common?", "Which one is the riskiest?", "Suggest an order to work on them"]);
  fireEvent.click(screen.getByRole("button", { name: "Which one is the riskiest?" }));
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0].messages.at(-1)!.content).toBe("Which of #50, #52 and #54 is the riskiest?");
  expect((calls[0].extras as { selectedItems?: unknown }).selectedItems).toEqual(selection);
  // The selection isn't forced into the recently mentioned (the note carries it as the selection).
  expect(calls[0].extras?.recentRefs.some((r) => r.id === 52)).toBe(false);
});

test("several selected: a write on any of them is reported", async () => {
  const onItemWritten = vi.fn();
  const h = withItemChange([50, 52], { onApproveProposal: vi.fn(async () => null) }, onItemWritten);
  await h.onApproveProposal({ workItemId: 52, field: "System.Title", newValue: "x" } as never);
  await h.onApproveProposal({ workItemId: 9, field: "System.Title", newValue: "x" } as never);
  expect(onItemWritten).toHaveBeenCalledTimes(1);
});

test("opened from a menu (boardNotice): a write asks to refresh the board, without asking the form", async () => {
  const onItemChanged = vi.fn(async () => "refreshed");
  const { s } = setup({ run: titleProposalRun(), boardNotice: true, onItemChanged });
  render(<PanelChat setup={s} />);
  fireEvent.click(screen.getByRole("button", { name: "What happened in the last week?" }));
  fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
  await screen.findByText("The work item changed in Azure DevOps. Refresh the board to see the change.");
  expect(onItemChanged).not.toHaveBeenCalled();
});

test("every question has the work item first among the recently mentioned (the conversation note)", async () => {
  const { s, calls } = setup();
  render(<PanelChat setup={s} />);
  fireEvent.click(screen.getByRole("button", { name: "What happened in the last week?" }));
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0].messages.at(-1)!.content).toBe("What happened with #3 in the last week?");
  expect(calls[0].extras?.recentRefs[0]).toEqual({ id: 3, title: "Filter the list", type: "User Story" });
});

test("a question from outside (ask) is sent right away", async () => {
  const { s, calls } = setup();
  render(<PanelChat setup={s} ask={{ text: "What's missing?", seq: 1 }} />);
  await waitFor(() => expect(calls.map((c) => c.messages.at(-1)!.content)).toEqual(["What's missing?"]));
});

test("the same question from outside is sent once; a new seq sends again", async () => {
  const { s, calls } = setup();
  const { rerender } = render(<PanelChat setup={s} ask={{ text: "What's missing?", seq: 1 }} />);
  await screen.findByText("Answer.");
  rerender(<PanelChat setup={s} ask={{ text: "What's missing?", seq: 1 }} />);
  rerender(<PanelChat setup={s} ask={{ text: "And test cases?", seq: 2 }} />);
  await waitFor(() => expect(calls.map((c) => c.messages.at(-1)!.content)).toEqual(["What's missing?", "And test cases?"]));
});

test("the chat is saved per work item in sessionStorage", async () => {
  const { s } = setup();
  const { unmount } = render(<PanelChat setup={{ ...s, saveDelayMs: 0 }} ask={{ text: "Hi", seq: 1 }} />);
  await screen.findByText("Answer.");
  await waitFor(() => expect(sessionStorage.getItem("boardmate.chat.v1.p1.wi.3")).toContain("Hi"));
  expect(sessionStorage.getItem("boardmate.chat.v1.p1")).toBeNull();
  unmount();
});

test("withItemChange: writes that touch the work item are reported, others aren't", async () => {
  const changed = vi.fn();
  const h = withItemChange(
    3,
    {
      onApproveProposal: vi.fn(async () => null),
      onApplyCustomField: vi.fn(async () => null),
      onApplyLink: vi.fn(async () => {}),
      onCreateWorkItem: vi.fn(async () => ({ id: 9, title: "x", type: "Task", state: "New" })),
    },
    changed,
  );
  await h.onApproveProposal({ workItemId: 4, field: "System.Title", newValue: "x" });
  await h.onApplyLink!({ sourceId: 4, targetId: 5, type: "related", action: "add" });
  await h.onCreateWorkItem!({ type: "Task", title: "x", parentId: 8 });
  expect(changed).not.toHaveBeenCalled();
  await h.onApproveProposal({ workItemId: 3, field: "System.Title", newValue: "x" });
  await h.onApplyCustomField!({ workItemId: 3 } as never);
  await h.onApplyLink!({ sourceId: 4, targetId: 3, type: "child", action: "add" });
  await h.onCreateWorkItem!({ type: "Task", title: "x", parentId: 3 });
  expect(changed).toHaveBeenCalledTimes(4);
  // A failed call reports nothing and the error goes on to the card.
  const failing = withItemChange(3, { onApproveProposal: vi.fn(async () => Promise.reject(new Error("conflict"))) }, changed);
  await expect(failing.onApproveProposal({ workItemId: 3, field: "System.Title", newValue: "x" })).rejects.toThrow("conflict");
  expect(changed).toHaveBeenCalledTimes(4);
});

test("after a write on the work item: the form updates, otherwise a prompt to reload", async () => {
  const approve = vi.fn(async () => null);
  const run = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 3, field: "System.Title", newValue: "New title" } };
    yield { type: "done" };
  });
  const onItemChanged = vi.fn(async () => "refreshed");
  const { s } = setup({ run, handlers: { onApproveProposal: approve }, onItemChanged });
  render(<PanelChat setup={s} ask={{ text: "Change the title", seq: 1 }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
  await screen.findByText("The work item changed, and the form is updated.");
  expect(onItemChanged).toHaveBeenCalled();
});

test("the form has unsaved changes or the call is missing: the prompt to reload", async () => {
  const run = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 3, field: "System.Title", newValue: "New title" } };
    yield { type: "done" };
  });
  const { s } = setup({ run, onItemChanged: vi.fn(async () => "dirty") });
  render(<PanelChat setup={s} ask={{ text: "Change the title", seq: 1 }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
  await screen.findByText(/Reload the work item to see the change/);
});

test("withItemChange: a write that may have been saved (uncertain) is reported too", async () => {
  const changed = vi.fn();
  const h = withItemChange(3, { onApproveProposal: vi.fn(async () => Promise.reject(Object.assign(new Error("maybe"), { uncertain: true }))) }, changed);
  await expect(h.onApproveProposal({ workItemId: 3, field: "System.Title", newValue: "x" })).rejects.toThrow("maybe");
  expect(changed).toHaveBeenCalledTimes(1);
});

test("a late 'refreshed' answer replaces the prompt to reload", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let answer: (v: string) => void = () => {};
    const onItemChanged = vi.fn(() => new Promise<string>((r) => (answer = r)));
    const run = vi.fn(async function* (): AsyncIterable<SseChunk> {
      yield { type: "proposal", proposal: { workItemId: 3, field: "System.Title", newValue: "New title" } };
      yield { type: "done" };
    });
    const { s } = setup({ run, onItemChanged });
    render(<PanelChat setup={s} ask={{ text: "Change the title", seq: 1 }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
    await waitFor(() => expect(onItemChanged).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(5000);
    await screen.findByText(/Reload the work item/);
    answer("refreshed");
    await screen.findByText("The work item changed, and the form is updated.");
  } finally {
    vi.useRealTimers();
  }
});

test("focus: a question from outside focuses the chat's box; without a question focus stays on the tab", async () => {
  document.body.innerHTML = '<button id="insp-tab-chat">Chat</button>';
  const { s } = setup();
  const { unmount } = render(<PanelChat setup={s} />);
  await waitFor(() => expect(document.activeElement?.id).toBe("insp-tab-chat"));
  unmount();
  render(<PanelChat setup={s} ask={{ text: "Hi", seq: 1 }} />);
  await waitFor(() => expect(document.activeElement?.tagName).toBe("TEXTAREA"));
});

test("the chat's AI label shows in the panel", () => {
  const { s } = setup();
  render(<PanelChat setup={s} />);
  screen.getByTestId("ai-disclaimer");
});

function titleProposalRun() {
  return vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 3, field: "System.Title", newValue: "New title" } };
    yield { type: "done" };
  });
}

test("the line about the form can be dismissed", async () => {
  const { s } = setup({ run: titleProposalRun(), onItemChanged: vi.fn(async () => "dirty") });
  render(<PanelChat setup={s} ask={{ text: "Change the title", seq: 1 }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
  await screen.findByText(/Reload the work item/);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss message" }));
  expect(screen.queryByText(/Reload the work item/)).toBeNull();
});

test("the 'form is updated' line disappears by itself", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const { s } = setup({ run: titleProposalRun(), onItemChanged: vi.fn(async () => "refreshed") });
    render(<PanelChat setup={s} ask={{ text: "Change the title", seq: 1 }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
    await screen.findByText("The work item changed, and the form is updated.");
    await vi.advanceTimersByTimeAsync(8000);
    expect(screen.queryByText("The work item changed, and the form is updated.")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("a write on the work item is reported right away (the Insights tab marks the analysis as stale)", async () => {
  const onItemWritten = vi.fn();
  const { s } = setup({ run: titleProposalRun(), onItemWritten });
  render(<PanelChat setup={s} ask={{ text: "Change the title", seq: 1 }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
  await waitFor(() => expect(onItemWritten).toHaveBeenCalledTimes(1));
});

test("a new question from outside while a response streams interrupts it, like Enter in the hub", async () => {
  const calls: string[] = [];
  const run = vi.fn(async function* (messages: ChatTurn[], signal: AbortSignal): AsyncIterable<SseChunk> {
    calls.push(messages.at(-1)!.content);
    if (calls.length === 1) {
      yield { type: "delta", text: "Partial answer" };
      await new Promise((r) => signal.addEventListener("abort", r));
      return;
    }
    yield { type: "delta", text: "Second answer." };
    yield { type: "done" };
  });
  const { s } = setup({ run });
  const { rerender } = render(<PanelChat setup={s} ask={{ text: "First", seq: 1 }} />);
  await screen.findByText("Partial answer");
  rerender(<PanelChat setup={s} ask={{ text: "Second", seq: 2 }} />);
  await screen.findByText("Second answer.");
  expect(calls).toEqual(["First", "Second"]);
  // The interrupted response stays, marked as interrupted, and is sent that way to the engine.
  expect(screen.getAllByTestId("chat-interrupted").length).toBeGreaterThanOrEqual(1);
  const history = (run.mock.calls[1][0] as ChatTurn[]).map((x) => [x.role, x.content, x.interrupted ?? false]);
  expect(history).toEqual([
    ["user", "First", false],
    ["assistant", "Partial answer", true],
    ["user", "Second", false],
  ]);
});

const HELP = { check: "testable-criteria", workItemId: 3, title: "Criteria not measurable", detail: "Says fast." } as const;

test("Help me: the question is sent with insightsHelp; the next question without; Try again keeps the help", async () => {
  let fail = true;
  const calls: { text: string; help: unknown }[] = [];
  const run = vi.fn(async function* (messages: ChatTurn[], _s: AbortSignal, extras?: ChatRunExtras & { insightsHelp?: unknown }): AsyncIterable<SseChunk> {
    calls.push({ text: messages.at(-1)!.content, help: extras?.insightsHelp });
    if (fail) {
      fail = false;
      yield { type: "error", message: "Temporary error" };
      return;
    }
    yield { type: "delta", text: "Answer." };
    yield { type: "done" };
  });
  const { s } = setup({ run });
  render(<PanelChat setup={s} ask={{ text: 'Help me fix "Criteria not measurable" in #3', seq: 1, help: HELP }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByText("Answer.");
  const input = screen.getByPlaceholderText("Ask about #3…");
  fireEvent.input(input, { target: { value: "Make the criteria stricter" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(calls).toHaveLength(3));
  expect(calls).toEqual([
    { text: 'Help me fix "Criteria not measurable" in #3', help: HELP },
    { text: 'Help me fix "Criteria not measurable" in #3', help: HELP },
    { text: "Make the criteria stricter", help: undefined },
  ]);
});
