import { test, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import { ChatPanel } from "./ChatPanel";
import { chatStore, type ChatStore } from "./chat-persistence";
import { loadQuestions } from "../testquestions/store";
import type { SseChunk } from "@boardmate/shared";
import { t } from "../i18n/en-chat";

// "Save as test question".

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

function answering(chunks: SseChunk[]) {
  return async function* run(): AsyncIterable<SseChunk> {
    for (const c of chunks) yield c;
  };
}

async function ask(text: string) {
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: text } });
  fireEvent.click(screen.getByText(t("chat.send")));
}

const userMsg = (text: string) => screen.getByText(text).closest(".msg") as HTMLElement;

test("a response with turn-tools: the question can be saved with the response's tool and becomes a check mark; the counter shows", async () => {
  render(
    <ChatPanel
      store={chatStore}
      projectId="p1"
      run={answering([
        { type: "delta", text: "The work item is about sign-in." },
        { type: "turn-tools", firstTool: "get_work_item" },
        { type: "done" },
      ])}
      onApproveProposal={vi.fn()}
    />,
  );
  expect(screen.queryByRole("button", { name: /Test questions/ })).toBeNull();
  await ask("What does #5 say?");
  const save = await within(userMsg("What does #5 say?")).findByRole("button", { name: "Save as test question" });
  fireEvent.click(save);
  await within(userMsg("What does #5 say?")).findByRole("button", { name: "Saved as test question" });
  expect(loadQuestions("p1")).toEqual([{ question: "What does #5 say?", expectTool: "get_work_item", savedAt: expect.any(Number) }]);
  await screen.findByRole("button", { name: "Test questions (1)" });
});

test("a response without a tool (firstTool null) can be saved with expectTool null", async () => {
  render(
    <ChatPanel
      store={chatStore}
      projectId="p1"
      run={answering([{ type: "delta", text: "Hi!" }, { type: "turn-tools", firstTool: null }, { type: "done" }])}
      onApproveProposal={vi.fn()}
    />,
  );
  await ask("hi");
  fireEvent.click(await within(userMsg("hi")).findByRole("button", { name: "Save as test question" }));
  await waitFor(() => expect(loadQuestions("p1")[0]?.expectTool).toBeNull());
});

test("without turn-tools (error or interruption) the question can't be saved", async () => {
  render(
    <ChatPanel
      store={chatStore}
      projectId="p1"
      run={answering([{ type: "delta", text: "Half" }, { type: "error", message: "down" }])}
      onApproveProposal={vi.fn()}
    />,
  );
  await ask("What does #5 say?");
  await screen.findByText("Half");
  expect(within(userMsg("What does #5 say?")).queryByRole("button", { name: "Save as test question" })).toBeNull();
});

test("an invalid firstTool (not a string or null) is ignored", async () => {
  render(
    <ChatPanel
      store={chatStore}
      projectId="p1"
      run={answering([{ type: "delta", text: "answer" }, { type: "turn-tools", firstTool: 5 as never }, { type: "done" }])}
      onApproveProposal={vi.fn()}
    />,
  );
  await ask("question");
  await screen.findByText("answer");
  expect(within(userMsg("question")).queryByRole("button", { name: "Save as test question" })).toBeNull();
});

test("the response's tool follows the chat in sessionStorage: the button is there after reload", async () => {
  const run = answering([{ type: "delta", text: "answer" }, { type: "turn-tools", firstTool: "list_areas" }, { type: "done" }]);
  const first = render(<ChatPanel store={chatStore} projectId="p1" saveDelayMs={0} run={run} onApproveProposal={vi.fn()} />);
  await ask("Which areas are there?");
  await within(userMsg("Which areas are there?")).findByRole("button", { name: "Save as test question" });
  // The chat (the ↑ recall list has a key of its own).
  await waitFor(() => expect(sessionStorage.getItem("boardmate.chat.v1.p1")).toContain("list_areas"));
  first.unmount();
  render(<ChatPanel store={chatStore} projectId="p1" run={run} onApproveProposal={vi.fn()} />);
  fireEvent.click(within(userMsg("Which areas are there?")).getByRole("button", { name: "Save as test question" }));
  await waitFor(() => expect(loadQuestions("p1")[0]?.expectTool).toBe("list_areas"));
});

test("Test questions (n) opens the export view for the project and recounts when it closes", async () => {
  let close: () => void = () => {};
  const openQuestions = vi.fn((_p: string, onClose: () => void) => {
    close = onClose;
  });
  const store: ChatStore = { ...chatStore, openQuestions };
  localStorage.setItem(
    "boardmate.testquestions.v1.p1",
    JSON.stringify({ v: 1, questions: [{ question: "a", expectTool: null, savedAt: 1 }, { question: "b", expectTool: null, savedAt: 1 }] }),
  );
  render(<ChatPanel store={store} projectId="p1" run={answering([])} onApproveProposal={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Test questions (2)" }));
  expect(openQuestions).toHaveBeenCalledWith("p1", expect.any(Function));
  localStorage.clear();
  close();
  await waitFor(() => expect(screen.queryByRole("button", { name: /Test questions/ })).toBeNull());
});

test("a failed save (blocked storage) says so (role=status); a successful one gives the check mark", async () => {
  const saveQuestion = vi.fn(() => false);
  const run = answering([{ type: "delta", text: "answer" }, { type: "turn-tools", firstTool: "list_areas" }, { type: "done" }]);
  const first = render(<ChatPanel store={{ ...chatStore, saveQuestion }} projectId="p1" run={run} onApproveProposal={vi.fn()} />);
  await ask("question");
  fireEvent.click(await within(userMsg("question")).findByRole("button", { name: "Save as test question" }));
  expect((await within(userMsg("question")).findByRole("status")).textContent).toBe("Something went wrong. Try again.");
  within(userMsg("question")).getByRole("button", { name: "Save as test question" });
  first.unmount();
  render(<ChatPanel store={chatStore} projectId="p1" run={run} onApproveProposal={vi.fn()} />);
  await ask("question 2");
  fireEvent.click(await within(userMsg("question 2")).findByRole("button", { name: "Save as test question" }));
  // Successful save: the check mark and the button's new name (the chat log is a live region), no error line.
  await within(userMsg("question 2")).findByRole("button", { name: "Saved as test question" });
  expect(within(userMsg("question 2")).queryByRole("status")).toBeNull();
});

test("without the storage's test question functions no button is shown", async () => {
  const store: ChatStore = { load: chatStore.load, save: chatStore.save, clear: chatStore.clear };
  render(
    <ChatPanel
      store={store}
      projectId="p1"
      run={answering([{ type: "delta", text: "answer" }, { type: "turn-tools", firstTool: "list_areas" }, { type: "done" }])}
      onApproveProposal={vi.fn()}
    />,
  );
  await ask("question");
  await screen.findByText("answer");
  expect(within(userMsg("question")).queryByRole("button", { name: "Save as test question" })).toBeNull();
});
