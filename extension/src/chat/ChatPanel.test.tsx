import { test, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import { ChatPanel, toChatTurns } from "./ChatPanel";
import { chatStore } from "./chat-persistence";
import type { ChatTurn, CreateProposal, SseChunk } from "@boardmate/shared";
import { t, fill } from "../i18n/en-chat-lazy";
import { t as tc } from "../i18n/en-cards";
const tCards = tc;

/** The field card's title: "AI suggestion · <field> on #id" — matches the "<field> on" part. */
const isCardTitle = (content: string, el: Element | null) =>
  el?.tagName === "SPAN" && el.parentElement?.tagName === "H3" && /^.+ on$/.test(content);

test("the assistant's greeting is never sent to the engine as part of the history", async () => {
  let captured: ChatTurn[] | undefined;
  async function* run(messages: ChatTurn[]): AsyncIterable<SseChunk> {
    captured = messages;
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(captured).toEqual([{ role: "user", content: "hi" }]));
});

test("sending a message calls run with the whole history including the new utterance", async () => {
  let captured: ChatTurn[] | undefined;
  async function* run(messages: ChatTurn[]): AsyncIterable<SseChunk> {
    captured = messages;
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), {
    target: { value: "Summarize #123" },
  });
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(captured).toEqual([{ role: "user", content: "Summarize #123" }]));
});

test("streaming delta text grows in the UI as it arrives", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Work item" };
    yield { type: "delta", text: " #123" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("Work item #123");
});

test("the typing indicator shows while the response is awaited, before the first delta or status", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  async function* run(): AsyncIterable<SseChunk> {
    await gate;
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByTestId("chat-typing");

  release();
  await screen.findByText("answer");
  expect(screen.queryByTestId("chat-typing")).toBeNull();
});

test("the typing indicator hides as soon as a status line (tool call) shows instead", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "status", text: "Using get_work_item…" };
    await gate;
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByTestId("chat-status");
  expect(screen.queryByTestId("chat-typing")).toBeNull();
  release();
  await waitFor(() => expect(screen.queryByTestId("chat-status")).toBeNull());
});

test("screen readers: the log is a live region, the typing indicator and status line are status, the error is alert", async () => {
  const g = gated();
  const { container } = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} />);
  const log = container.querySelector(".chat-log")!;
  // The log isn't live itself (a streamed answer would be read delta by delta, and the cards' statuses twice).
  expect(log.getAttribute("role")).toBe("log");
  expect(log.getAttribute("aria-live")).toBe("off");
  ask("hi");
  const typing = await screen.findByRole("status", { name: t("chat.typing") });
  expect(typing.closest("[data-testid=chat-typing]")).not.toBeNull();
  expect(typing.textContent).toBe(t("chat.typing"));
  g.push({ type: "status", text: "Using get_work_item…" });
  expect((await screen.findByTestId("chat-status")).getAttribute("role")).toBe("status");
  g.push({ type: "error", message: "backend responded 500" });
  expect((await screen.findByRole("alert")).textContent).toContain("backend responded 500");
});

test("empty state (X2): a centred welcome naming the project, a subtitle and four starter cards; no uppercase group rows", () => {
  const { container } = render(<ChatPanel store={chatStore} run={async function* () {}} onApproveProposal={vi.fn()} projectName="Boardmate Demo" />);
  screen.getByRole("heading", { name: "What can I help with in Boardmate Demo?" });
  screen.getByText(t("chat.welcomeSub"));
  const cards = container.querySelectorAll(".starter-card");
  expect(cards).toHaveLength(4);
  // Each card: icon (decoration), title and subtitle; real buttons.
  for (const card of cards) {
    expect(card.tagName).toBe("BUTTON");
    expect(card.querySelector(".starter-card-icon")?.getAttribute("aria-hidden")).toBe("true");
    expect(card.querySelector(".starter-card-title")?.textContent).toBeTruthy();
    expect(card.querySelector(".starter-card-sub")?.textContent).toBeTruthy();
  }
  expect(container.querySelector(".starter-group, .starter-group-label")).toBeNull();
  expect(screen.queryByText("Find")).toBeNull();
});

test("without a project name the welcome is generic", () => {
  render(<ChatPanel store={chatStore} run={async function* () {}} onApproveProposal={vi.fn()} />);
  screen.getByRole("heading", { name: t("chat.welcomePlain") });
});

test("the welcome disappears once the conversation starts; the first answer has the avatar (X1)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectName="P" />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("answer");
  expect(container.querySelector(".chat-welcome")).toBeNull();
  expect(screen.getByText("answer").closest(".msg")?.querySelector(".msg-avatar")).toBeTruthy();
});

test("the input is focused right when the chat loads", () => {
  render(<ChatPanel store={chatStore} run={async function* () {}} onApproveProposal={vi.fn()} />);
  expect(document.activeElement).toBe(screen.getByPlaceholderText(t("chat.placeholder")));
});

test("the placeholder mentions # for work items and @ for people", () => {
  render(<ChatPanel store={chatStore} run={async function* () {}} onApproveProposal={vi.fn()} />);
  screen.getByPlaceholderText("Ask about the project – type # for work items or @ for people");
});

test("Shift+Enter inserts a new line instead of sending (multi-line field)", () => {
  const run = vi.fn();
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  const input = screen.getByPlaceholderText(t("chat.placeholder")) as HTMLTextAreaElement;
  expect(input.tagName).toBe("TEXTAREA");
  fireEvent.input(input, { target: { value: "line 1" } });
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  // The line break itself is handled by the browser's default textarea behavior
  // (nothing to unit test in jsdom) — we only pin that it is NOT sent.
  expect(run).not.toHaveBeenCalled();
});

test("Enter in the text field sends the message", async () => {
  let captured: ChatTurn[] | undefined;
  async function* run(messages: ChatTurn[]): AsyncIterable<SseChunk> {
    captured = messages;
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  const input = screen.getByPlaceholderText(t("chat.placeholder"));
  fireEvent.input(input, { target: { value: "hi" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(captured).toEqual([{ role: "user", content: "hi" }]));
});

test("Shift+Enter does NOT send the message (for line breaks)", () => {
  const run = vi.fn();
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  const input = screen.getByPlaceholderText(t("chat.placeholder"));
  fireEvent.input(input, { target: { value: "hi" } });
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(run).not.toHaveBeenCalled();
});

test("the AI label is the line under the composer (X3): AI-generated, may be wrong, verify — no banner at the top", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  const note = screen.getByTestId("ai-disclaimer");
  expect(note.textContent).toContain("AI-generated");
  expect(note.textContent).toMatch(/verify/i);
  // Under the input, with the keyboard hint, inside the composer.
  const hint = note.closest(".chat-hint")!;
  expect(hint.textContent).toContain("Enter to send · Shift+Enter for a new line");
  expect(hint.previousElementSibling?.classList.contains("chat-input-row")).toBe(true);
  expect(container.querySelector(".chat-panel > .dt-note")).toBeNull();
  // It stays during the conversation.
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("answer");
  screen.getByTestId("ai-disclaimer");
});

test("composer (X3): Send is an icon button inside the field with a name; disabled while empty; becomes Stop while streaming", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  async function* run(): AsyncIterable<SseChunk> {
    await gate;
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  const send = screen.getByRole("button", { name: t("chat.send") }) as HTMLButtonElement;
  expect(send.closest(".chat-input-row")).toBeTruthy();
  expect(send.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(send.disabled).toBe(true);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  expect(send.disabled).toBe(false);
  fireEvent.click(send);
  const stop = await screen.findByRole("button", { name: t("chat.stop") });
  expect(stop.closest(".chat-input-row")).toBeTruthy();
  release();
  await screen.findByRole("button", { name: t("chat.send") });
});

test("a status line shows during tool calls", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "status", text: "Using get_work_item…" };
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("Using get_work_item…");
});

test("proposal card: onApproveProposal is called only on click, with exactly the received payload", async () => {
  const onApproveProposal = vi.fn(async () => {});
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new text" } };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText(isCardTitle);
  expect(onApproveProposal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(t("preview.approve")));
  await waitFor(() =>
    expect(onApproveProposal).toHaveBeenCalledWith({
      workItemId: 7,
      field: "System.Description",
      newValue: "new text",
    }),
  );
});

test("proposal card: Discard never writes to the work item and the card collapses to 'Discarded'", async () => {
  const onApproveProposal = vi.fn(async () => {});
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "x" } };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText(isCardTitle);
  fireEvent.click(screen.getByText(t("chat.reject")));
  await screen.findByText(t("chat.proposalRejected"));
  expect(screen.queryByText(t("preview.approve"))).toBeNull();
  expect(onApproveProposal).not.toHaveBeenCalled();
});

test("several utterances in a row keep earlier turns in the history sent to run", async () => {
  let callCount = 0;
  const seenHistories: ChatTurn[][] = [];
  async function* run(messages: ChatTurn[]): AsyncIterable<SseChunk> {
    callCount++;
    seenHistories.push(messages);
    yield { type: "delta", text: `answer${callCount}` };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);

  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "first" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("answer1");

  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "second" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("answer2");

  expect(seenHistories[1]).toEqual([
    { role: "user", content: "first" },
    { role: "assistant", content: "answer1" },
    { role: "user", content: "second" },
  ]);
  expect(screen.getByText("first")).toBeTruthy();
  expect(screen.getByText("answer1")).toBeTruthy();
});

test("a new utterance aborts an ongoing stream — late chunks from the old one are ignored", async () => {
  let firstSignal: AbortSignal | undefined;
  let releaseSecond!: () => void;
  const secondReady = new Promise<void>((r) => {
    releaseSecond = r;
  });
  let call = 0;
  async function* run(_messages: ChatTurn[], signal: AbortSignal): AsyncIterable<SseChunk> {
    call++;
    if (call === 1) {
      firstSignal = signal;
      yield { type: "delta", text: "A" };
      await secondReady; // keep the stream open until the second utterance has started
      if (signal.aborted) return; // simulates completeStream stopping on abort
      yield { type: "delta", text: "-OLD" };
      yield { type: "done" };
    } else {
      yield { type: "delta", text: "B" };
      yield { type: "done" };
    }
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "first" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("A");

  // The Send button is now Stop while a stream is running; Enter still replaces.
  const field = screen.getByPlaceholderText(t("chat.placeholder"));
  fireEvent.input(field, { target: { value: "second" } });
  fireEvent.keyDown(field, { key: "Enter" });
  releaseSecond();
  await screen.findByText("B");

  expect(firstSignal?.aborted).toBe(true);
  expect(screen.queryByText(/OLD/)).toBeNull();
});

test("an error chunk is shown to the user", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "error", message: "too many tool calls" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText(/too many tool calls/);
});

test("several proposals in the same utterance show as separate cards, not just the last", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 1, field: "System.Description", newValue: "a" } };
    yield { type: "proposal", proposal: { workItemId: 2, field: "System.Description", newValue: "b" } };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  // Both should be visible AT THE SAME TIME (not just briefly one after the other) — wait for
  // the last and check the first is still there then.
  // Word boundary (\b) so "#1"/"#2" don't happen to match "#123" in the assistant's greeting.
  await screen.findByText(/#2\b/);
  expect(screen.queryByText(/#1\b/)).toBeTruthy();
  expect(screen.getAllByText(t("preview.approve"))).toHaveLength(2);
});

test("work item references in the chat bubble become clickable links in a new tab when workItemUrl is set", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "see #123 for more" };
    yield { type: "done" };
  }
  const workItemUrl = (id: number) => `https://dev.azure.com/org/proj/_workitems/edit/${id}`;
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={workItemUrl} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  const link = await screen.findByText("#123");
  expect(link.tagName).toBe("A");
  expect(link.getAttribute("href")).toBe("https://dev.azure.com/org/proj/_workitems/edit/123");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
});

test("without workItemUrl the message renders as plain text, no link", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "see #123 for more" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("see #123 for more");
  expect(screen.queryByRole("link")).toBeNull();
});

test("the proposal card's #id becomes a clickable link when workItemUrl is set", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "x" } };
    yield { type: "done" };
  }
  const workItemUrl = (id: number) => `https://dev.azure.com/org/proj/_workitems/edit/${id}`;
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={workItemUrl} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  const link = await screen.findByText("#7");
  expect(link.tagName).toBe("A");
  expect(link.getAttribute("href")).toBe("https://dev.azure.com/org/proj/_workitems/edit/7");
});

test("a proposal for an unsupported field isn't shown as approvable", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 1, field: "System.History", newValue: "x" } };
    yield { type: "proposal", proposal: { workItemId: 2, field: "System.Description", newValue: "y" } };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText(/#2\b/);
  // Only the supported proposal (#2) should be approvable.
  expect(screen.getAllByText(t("preview.approve"))).toHaveLength(1);
});

test("a response in progress is aborted when the chat unmounts (no lingering AI cost)", async () => {
  let captured: AbortSignal | undefined;
  async function* run(_messages: ChatTurn[], signal: AbortSignal): AsyncIterable<SseChunk> {
    captured = signal;
    await new Promise(() => {});
    yield { type: "done" };
  }
  const { unmount } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(captured).toBeDefined());
  unmount();
  expect(captured!.aborted).toBe(true);
});

test("the assistant's response renders as markdown (bold and list become elements)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "**State:** New\n- *Task*" };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  const strong = await screen.findByText("State:");
  expect(strong.tagName).toBe("STRONG");
  const bubble = container.querySelector('.msg[data-role="assistant"]:last-of-type .bubble');
  expect(bubble?.querySelector("li em")?.textContent).toBe("Task");
});

test("the user's message isn't parsed as markdown but #id becomes a link", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "done" };
  }
  const workItemUrl = (id: number) => `https://dev.azure.com/org/proj/_workitems/edit/${id}`;
  const { container } = render(
    <ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={workItemUrl} />,
  );
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), {
    target: { value: "**important** check #9" },
  });
  fireEvent.click(screen.getByText(t("chat.send")));
  const link = await screen.findByText("#9");
  expect(link.tagName).toBe("A");
  const bubble = container.querySelector('.msg[data-role="user"] .bubble');
  expect(bubble?.querySelector("strong")).toBeNull();
  expect(bubble?.textContent).toBe("**important** check #9");
});

test("a markdown link in the assistant's response becomes no link — only the text shows, the target is dropped", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "[click](javascript:alert(1))" };
    yield { type: "done" };
  }
  const workItemUrl = (id: number) => `https://dev.azure.com/org/proj/_workitems/edit/${id}`;
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={workItemUrl} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("click");
  expect(screen.queryByRole("link")).toBeNull();
  expect(container.innerHTML).not.toContain("javascript");
});

const urlFor = (id: number) => `https://dev.azure.com/org/proj/_workitems/edit/${id}`;

async function* noRun(): AsyncIterable<SseChunk> {}

async function submit(text = "hi") {
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: text } });
  fireEvent.click(screen.getByText(t("chat.send")));
}

test("a known ref renders as a chip with title, link in a new tab", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "refs", refs: [{ id: 123, title: "Change color", type: "Task", state: "New" }] };
    yield { type: "delta", text: "see #123 for more" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit();
  const title = await screen.findByText("Change color");
  const chip = title.closest("a")!;
  expect(chip.getAttribute("href")).toBe(urlFor(123));
  expect(chip.getAttribute("target")).toBe("_blank");
  expect(chip.textContent).toContain("#123");
});

test("an unknown ref falls back to a plain #id link", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "refs", refs: [{ id: 1, title: "Other", type: "Bug", state: "New" }] };
    yield { type: "delta", text: "see #999" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit();
  const link = await screen.findByText("#999");
  expect(link.tagName).toBe("A");
  expect(link.getAttribute("href")).toBe(urlFor(999));
});

test("a ref with an empty title renders as unknown (plain #id link)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "refs", refs: [{ id: 5, title: "", type: "Bug", state: "New" }] };
    yield { type: "delta", text: "see #5" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit();
  const link = await screen.findByText("#5");
  expect(link.tagName).toBe("A");
  expect(link.className).not.toContain("wi-chip");
});

test("without workItemUrl the chip is a span, not a link", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "refs", refs: [{ id: 123, title: "Change color", type: "Task", state: "New" }] };
    yield { type: "delta", text: "see #123 now" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  await submit();
  await screen.findByText("Change color");
  expect(screen.queryByRole("link")).toBeNull();
});

test("a title with HTML renders as text, never as an element", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "refs", refs: [{ id: 123, title: "<b>x</b>", type: "Task", state: "New" }] };
    yield { type: "delta", text: "see #123" };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit();
  await screen.findByText("<b>x</b>");
  expect(container.querySelector(".chat-log b")).toBeNull();
});

test("a refs chunk arriving after the text upgrades already rendered #ids to chips", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "see #123" };
    await new Promise((r) => setTimeout(r, 20));
    yield { type: "refs", refs: [{ id: 123, title: "Late title", type: "Bug", state: "New" }] };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit();
  await screen.findByText("#123");
  await screen.findByText("Late title");
});

test("refs accumulate: a later delta chunk doesn't replace earlier refs", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "refs", refs: [{ id: 1, title: "First", type: "Bug", state: "New" }] };
    yield { type: "refs", refs: [{ id: 2, title: "Second", type: "Task", state: "New" }] };
    yield { type: "delta", text: "#1 and #2" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit();
  await screen.findByText("First");
  await screen.findByText("Second");
});

test("the user's own #id becomes a chip when the work item is known", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "refs", refs: [{ id: 2, title: "Own title", type: "Task", state: "New" }] };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit("tell me about #2");
  await screen.findByText("Own title");
});

test("the proposal card shows a chip for a known ref", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "refs", refs: [{ id: 7, title: "The card's work item", type: "Bug", state: "New" }] };
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "x" } };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit();
  await screen.findByText("The card's work item");
});

test("a ref with only whitespace as title renders as unknown (plain #id link)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "refs", refs: [{ id: 5, title: "   ", type: "Bug", state: "New" }] };
    yield { type: "delta", text: "see #5" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit();
  const link = await screen.findByText("#5");
  expect(link.className).not.toContain("wi-chip");
});

// ---- auto-scroll, stop, new conversation, copy, starters ----

function ask(text: string) {
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: text } });
  fireEvent.click(screen.getByText(t("chat.send")));
}

function mockLog(container: Element, scrollTop: number) {
  const log = container.querySelector(".chat-log") as HTMLElement;
  Object.defineProperty(log, "scrollHeight", { value: 1000, configurable: true });
  Object.defineProperty(log, "clientHeight", { value: 200, configurable: true });
  Object.defineProperty(log, "scrollTop", { value: scrollTop, writable: true, configurable: true });
  fireEvent.scroll(log);
  return log;
}

function gated() {
  const queue: SseChunk[] = [];
  let wake: (() => void) | null = null;
  let done = false;
  async function* run(_m: ChatTurn[], signal: AbortSignal): AsyncIterable<SseChunk> {
    signal.addEventListener("abort", () => wake?.());
    while (true) {
      while (queue.length) yield queue.shift()!;
      if (done) return;
      await new Promise<void>((r) => (wake = r));
    }
  }
  const push = (c: SseChunk) => {
    queue.push(c);
    wake?.();
  };
  const finish = () => {
    done = true;
    wake?.();
  };
  return { run, push, finish };
}

test("auto-scroll: scrolls to the bottom on a new delta when the user is near the bottom", async () => {
  const g = gated();
  const { container } = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} />);
  const log = mockLog(container, 750); // 1000-750-200 = 50 px from the bottom
  ask("hi");
  g.push({ type: "delta", text: "answer" });
  await screen.findByText("answer");
  await waitFor(() => expect(log.scrollTop).toBe(1000));
  g.finish();
});

test("auto-scroll: doesn't jump when the user scrolled up during the response", async () => {
  const g = gated();
  const { container } = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} />);
  ask("hi");
  g.push({ type: "delta", text: "start" });
  await screen.findByText("start");
  const log = mockLog(container, 100);
  g.push({ type: "delta", text: " answer" });
  await screen.findByText("start answer");
  expect(log.scrollTop).toBe(100);
  g.finish();
});

test("auto-scroll: when the user sends, the view follows to the bottom even if they scrolled up", async () => {
  const g = gated();
  const { container } = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} />);
  const log = mockLog(container, 100); // 700 px from the bottom
  ask("hi");
  g.push({ type: "delta", text: "answer" });
  await screen.findByText("answer");
  await waitFor(() => expect(log.scrollTop).toBe(1000));
  g.finish();
});

test("auto-scroll: a starter card's question also follows to the bottom when sent", async () => {
  const g = gated();
  const { container } = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} />);
  const log = mockLog(container, 100);
  fireEvent.click(screen.getByText(t("chat.starterSprint")));
  fireEvent.click(screen.getByText(t("chat.send")));
  g.push({ type: "delta", text: "answer" });
  await screen.findByText("answer");
  await waitFor(() => expect(log.scrollTop).toBe(1000));
  g.finish();
});

test("auto-scroll: refs and types chunks (chips grow) also scroll to the bottom", async () => {
  const g = gated();
  const { container } = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  const log = mockLog(container, 750);
  const setHeight = (h: number) => Object.defineProperty(log, "scrollHeight", { value: h, configurable: true });
  ask("hi");
  await waitFor(() => expect(log.scrollTop).toBe(1000));
  // Preact runs effects after paint: wait for the delta effect before the height changes.
  setHeight(1200);
  g.push({ type: "delta", text: "see #5" });
  await waitFor(() => expect(log.scrollTop).toBe(1200));
  // The content grows when the chips appear; the user hasn't scrolled.
  setHeight(1500);
  g.push({ type: "refs", refs: [{ id: 5, title: "Error", type: "Bug", state: "New" }] });
  await screen.findByText("Error");
  await waitFor(() => expect(log.scrollTop).toBe(1500));
  setHeight(1800);
  g.push({ type: "types", types: [bugLook] });
  await waitFor(() => expect(log.scrollTop).toBe(1800));
  g.finish();
});

test("stop: replaces Send, aborts the signal, keeps the partial response and ignores late chunks", async () => {
  const g = gated();
  let signal!: AbortSignal;
  const run = (m: ChatTurn[], s: AbortSignal) => {
    signal = s;
    return g.run(m, s);
  };
  let clock = 0;
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} now={() => clock} />);
  ask("hi");
  g.push({ type: "delta", text: "half" });
  await screen.findByText("half");
  clock += 1000; // long after sending — no double click
  expect(screen.queryByText(t("chat.send"))).toBeNull();
  fireEvent.click(screen.getByText(t("chat.stop")));
  expect(signal.aborted).toBe(true);
  g.push({ type: "delta", text: "LATE" });
  await screen.findByText(t("chat.stopped"));
  await waitFor(() => expect(screen.getByText(t("chat.send"))).toBeTruthy());
  expect(screen.getByText("half")).toBeTruthy();
  expect(screen.queryByText(/LATE/)).toBeNull();
  expect(screen.queryByTestId("chat-error")).toBeNull();
  expect(document.activeElement).toBe(screen.getByPlaceholderText(t("chat.placeholder")));
  // the note disappears on the next send
  ask("again");
  await waitFor(() => expect(screen.queryByText(t("chat.stopped"))).toBeNull());
});

test("new conversation: disabled with only the greeting", () => {
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} />);
  expect((screen.getByText(t("chat.newConversation")) as HTMLButtonElement).disabled).toBe(true);
});

test("new conversation mid-stream: aborts, clears, and late chunks don't end up in the new one", async () => {
  const g = gated();
  let signal!: AbortSignal;
  const run = (m: ChatTurn[], s: AbortSignal) => {
    signal = s;
    return g.run(m, s);
  };
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  g.push({ type: "delta", text: "old" });
  await screen.findByText("old");
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "draft" } });
  fireEvent.click(screen.getByText(t("chat.newConversation")));
  expect(signal.aborted).toBe(true);
  g.push({ type: "delta", text: "LATE" });
  await waitFor(() => expect(screen.queryByText("old")).toBeNull());
  expect(screen.queryByText(/LATE/)).toBeNull();
  expect(screen.queryByText("hi")).toBeNull();
  expect(screen.getByText(t("chat.starterSprint"))).toBeTruthy();
  expect(screen.getByText(t("chat.send"))).toBeTruthy();
  expect((screen.getByPlaceholderText(t("chat.placeholder")) as HTMLTextAreaElement).value).toBe("draft");
});

test("copy: sends the raw text to the clipboard and shows Copied", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "**bold** text" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  expect(screen.queryByLabelText(t("chat.copy"))).toBeNull();
  ask("hi");
  const btn = await screen.findByLabelText(t("chat.copy"));
  fireEvent.click(btn);
  expect(writeText).toHaveBeenCalledWith("**bold** text");
  await screen.findByText(t("chat.copied"));
});

test("copy: shows an error message when neither clipboard nor execCommand works", async () => {
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  Object.defineProperty(document, "execCommand", { value: vi.fn(() => false), configurable: true });
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  fireEvent.click(await screen.findByLabelText(t("chat.copy")));
  await screen.findByText(t("chat.copyFailed"));
});

test("copy: when the clipboard API is denied in the iframe the execCommand fallback is used and Copied shows", async () => {
  // ADO's host page doesn't delegate clipboard-write to the extension's iframe → writeText is rejected.
  const writeText = vi.fn().mockRejectedValue(new DOMException("blocked", "NotAllowedError"));
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  let copied = "";
  const execCommand = vi.fn((cmd: string) => {
    if (cmd !== "copy") return false;
    const active = document.activeElement as HTMLTextAreaElement | null;
    copied = active?.value ?? "";
    return true;
  });
  Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "line 1\nline 2" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  fireEvent.click(await screen.findByLabelText(t("chat.copy")));
  await screen.findByText(t("chat.copied"));
  expect(execCommand).toHaveBeenCalledWith("copy");
  expect(copied).toBe("line 1\nline 2");
  // The hidden text box is cleaned up.
  expect(document.querySelectorAll("textarea[data-copy-buffer]").length).toBe(0);
});

test("copy: not shown while the response streams", async () => {
  const g = gated();
  render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} />);
  ask("hi");
  g.push({ type: "delta", text: "running" });
  await screen.findByText("running");
  expect(screen.queryByLabelText(t("chat.copy"))).toBeNull();
  g.finish();
});

test("copy code: hidden while an unclosed code block streams, shown when the response is done", async () => {
  const g = gated();
  const { container } = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} />);
  ask("hi");
  g.push({ type: "delta", text: "```ts\nconst a = 1" });
  await waitFor(() => expect(container.querySelector(".tok-keyword")?.textContent).toBe("const"));
  expect(screen.queryByLabelText(t("chat.copyCode"))).toBeNull();
  g.push({ type: "done" });
  g.finish();
  await screen.findByLabelText(t("chat.copyCode"));
});

test("code in the user's message shows as a code block on a dark plate, without other markdown", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("**bold** `x`\n```sql\nselect <b>1</b>\n```");
  const bubble = await waitFor(() => {
    const b = container.querySelector('.msg[data-role="user"] .bubble');
    expect(b).not.toBeNull();
    return b!;
  });
  expect(bubble.querySelector(".code-block pre > code")?.textContent).toBe("select <b>1</b>");
  expect(bubble.querySelector(".code-lang")?.textContent).toBe("sql");
  expect(bubble.querySelector("b, strong")).toBeNull();
  expect(bubble.textContent).toContain("**bold** x");
});

test("starter card: a click fills the input with its question (nothing is sent); sending it hides the cards", async () => {
  let captured: ChatTurn[] | undefined;
  const runSpy = vi.fn();
  async function* run(messages: ChatTurn[]): AsyncIterable<SseChunk> {
    runSpy();
    captured = messages;
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  for (const k of ["chat.starterSprint", "chat.starterCriteria", "chat.starterBreakdown", "chat.starterWeek"] as const) {
    expect(screen.getByText(t(k))).toBeTruthy();
  }
  fireEvent.click(screen.getByText(t("chat.starterCriteria")));
  const box = screen.getByPlaceholderText(t("chat.placeholder")) as HTMLTextAreaElement;
  expect(box.value).toBe(t("chat.starterCriteriaText"));
  expect(runSpy).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(t("chat.starterSprint")));
  expect(box.value).toBe("What's left in the sprint?");
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(captured).toEqual([{ role: "user", content: "What's left in the sprint?" }]));
  await waitFor(() => expect(document.querySelector(".starter-card")).toBeNull());
});

// Type appearance from the engine (types chunks)

const bugLook = {
  name: "Bug",
  color: "#cc293d",
  iconDataUri: "data:image/svg+xml;base64,PHN2Zy8+",
  states: { New: "#b2b2b2" },
};

test("a types chunk gives the chips the ADO icon and state dot", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "types", types: [bugLook] };
    yield { type: "refs", refs: [{ id: 5, title: "Error", type: "Bug", state: "New" }] };
    yield { type: "delta", text: "see #5" };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit();
  await screen.findByText("Error");
  const chip = container.querySelector(".chat-log .wi-chip")!;
  expect(chip.querySelector("img")?.getAttribute("src")).toBe(bugLook.iconDataUri);
  expect(chip.querySelector(".wi-chip-dot")?.getAttribute("style")).toContain("#b2b2b2");
});

test("type appearance accumulates over utterances in the conversation", async () => {
  let turn = 0;
  async function* run(): AsyncIterable<SseChunk> {
    turn++;
    if (turn === 1) {
      yield { type: "types", types: [bugLook] };
      yield { type: "refs", refs: [{ id: 5, title: "Error", type: "Bug", state: "New" }] };
      yield { type: "delta", text: "see #5" };
    } else {
      // The engine only sends new types per utterance — Bug is already known.
      yield { type: "refs", refs: [{ id: 6, title: "Another error", type: "Bug", state: "New" }] };
      yield { type: "delta", text: "and #6" };
    }
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit("one");
  await screen.findByText("Error");
  await submit("two");
  const second = (await screen.findByText("Another error")).closest(".wi-chip")!;
  expect(second.querySelector("img")).toBeTruthy();
  expect(container.querySelectorAll(".chat-log .wi-chip img").length).toBeGreaterThanOrEqual(2);
});

test("new conversation resets the type appearance", async () => {
  let turn = 0;
  async function* run(): AsyncIterable<SseChunk> {
    turn++;
    if (turn === 1) yield { type: "types", types: [bugLook] };
    yield { type: "refs", refs: [{ id: 5, title: "Error", type: "Bug", state: "New" }] };
    yield { type: "delta", text: "see #5" };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={urlFor} />);
  await submit("one");
  await screen.findByText("Error");
  await waitFor(() => expect(container.querySelector(".chat-log .wi-chip img")).toBeTruthy());
  await waitFor(() => expect((screen.getByText(t("chat.send")) as HTMLButtonElement)).toBeTruthy());
  fireEvent.click(screen.getByText(t("chat.newConversation")));
  await waitFor(() => expect(screen.queryByText("Error")).toBeNull());
  await submit("two");
  await screen.findByText("Error");
  expect(container.querySelector(".chat-log .wi-chip img")).toBeNull();
});

// Final review F4: a double click on Send must not stop the response right away

test("Stop within 400 ms of sending is ignored (double click), later it stops", async () => {
  const g = gated();
  let signal!: AbortSignal;
  const run = (m: ChatTurn[], s: AbortSignal) => {
    signal = s;
    return g.run(m, s);
  };
  let clock = 10_000;
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} now={() => clock} />);
  ask("hi");
  const stopBtn = await screen.findByText(t("chat.stop"));
  clock += 399;
  fireEvent.click(stopBtn);
  expect(signal.aborted).toBe(false);
  g.push({ type: "delta", text: "the response continues" });
  await screen.findByText("the response continues");
  expect(screen.queryByText(t("chat.stopped"))).toBeNull();
  expect(screen.getByText(t("chat.stop"))).toBeTruthy();

  clock += 2; // now 401 ms after sending
  fireEvent.click(screen.getByText(t("chat.stop")));
  expect(signal.aborted).toBe(true);
  await screen.findByText(t("chat.stopped"));
});

// --- timestamps and a chat that survives navigation ---

import { chatStorageKey, type PersistedChat } from "./chat-persistence";

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

const TODAY_0905 = new Date(2026, 9, 19, 9, 5).getTime();

function store(projectId: string, chat: PersistedChat) {
  sessionStorage.setItem(chatStorageKey(projectId), JSON.stringify({ v: 1, ...chat }));
}

function stored(projectId: string): string | null {
  return sessionStorage.getItem(chatStorageKey(projectId));
}

test("a timestamp (HH:MM) shows under both the user's message and the assistant's answer", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} now={() => TODAY_0905} />);
  await submit("hi");
  await screen.findByText("answer");
  await waitFor(() => expect(container.querySelectorAll(".msg-time")).toHaveLength(2));
  const times = [...container.querySelectorAll(".msg-time")];
  const hhmm = new Date(TODAY_0905).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  expect(times.map((el) => el.textContent)).toEqual([hhmm, hhmm]);
  // Full time in the title, machine-readable in dateTime.
  expect(times[0]!.getAttribute("title")).toBe(new Date(TODAY_0905).toLocaleString());
  expect(times[0]!.getAttribute("dateTime")).toBe(new Date(TODAY_0905).toISOString());
});

test("a timestamp from another day shows with the date (d MMM HH:MM)", () => {
  const at = new Date(2026, 9, 18, 14, 30);
  store("p1", {
    history: [{ role: "user", content: "yesterday", at: at.getTime() }],
    refs: [],
    types: [],
  });
  const { container } = render(
    <ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} projectId="p1" now={() => TODAY_0905} />,
  );
  const expected = `${at.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
  expect(container.querySelector(".msg-time")?.textContent).toBe(expected);
});

test("at is NEVER sent to the engine — run gets only role + content", async () => {
  const calls: ChatTurn[][] = [];
  async function* run(messages: ChatTurn[]): AsyncIterable<SseChunk> {
    calls.push(messages);
    yield { type: "delta", text: `answer ${calls.length}` };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} now={() => TODAY_0905} />);
  await submit("one");
  await screen.findByText("answer 1");
  await waitFor(() => expect(screen.getByText(t("chat.send"))).toBeTruthy());
  await submit("two");
  await screen.findByText("answer 2");
  expect(calls[1]).toEqual([
    { role: "user", content: "one" },
    { role: "assistant", content: "answer 1" },
    { role: "user", content: "two" },
  ]);
  for (const turn of calls.flat()) expect(Object.keys(turn).sort()).toEqual(["content", "role"]);
});

test("restored history (also from storage) is sent without at", async () => {
  store("p1", { history: [{ role: "user", content: "before", at: 1 }, { role: "assistant", content: "then", at: 2 }], refs: [], types: [] });
  let captured: ChatTurn[] | undefined;
  async function* run(messages: ChatTurn[]): AsyncIterable<SseChunk> {
    captured = messages;
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" />);
  await submit("now");
  await waitFor(() =>
    expect(captured).toEqual([
      { role: "user", content: "before" },
      { role: "assistant", content: "then" },
      { role: "user", content: "now" },
    ]),
  );
  for (const turn of captured!) expect("at" in turn).toBe(false);
});

test("interrupted turns are sent with interrupted: true — responses are dropped first, a stopped question without a response is dropped (K6)", async () => {
  store("p1", {
    history: [
      { role: "user", content: "before", at: 1, interrupted: true },
      { role: "user", content: "question", at: 2 },
      { role: "assistant", content: "partial", at: 3, interrupted: true },
    ],
    refs: [],
    types: [],
  });
  let captured: ChatTurn[] | undefined;
  async function* run(messages: ChatTurn[]): AsyncIterable<SseChunk> {
    captured = messages;
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" />);
  await submit("now");
  await waitFor(() =>
    expect(captured).toEqual([
      { role: "user", content: "before", interrupted: true },
      { role: "user", content: "question" },
      { role: "assistant", content: "partial", interrupted: true },
      { role: "user", content: "now" },
    ]),
  );
});

test("a saved chat is restored on mount: history, chip with type appearance — no engine call", () => {
  store("p1", {
    history: [
      { role: "user", content: "check #5", at: TODAY_0905 },
      { role: "assistant", content: "see #5", at: TODAY_0905 },
    ],
    refs: [{ id: 5, title: "Error", type: "Bug", state: "New" }],
    types: [bugLook],
  });
  const run = vi.fn();
  const { container } = render(
    <ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" workItemUrl={urlFor} now={() => TODAY_0905} />,
  );
  expect(screen.getByText("check")).toBeTruthy();
  expect(screen.getAllByText("Error").length).toBe(2);
  expect(container.querySelector(".chat-log .wi-chip img")).toBeTruthy();
  // A response in progress isn't resumed — only the saved history is shown.
  expect(run).not.toHaveBeenCalled();
  expect(screen.queryByTestId("chat-sending")).toBeNull();
  // The welcome and starters aren't shown when there's history.
  expect(screen.queryByText(t("chat.starterSprint"))).toBeNull();
  expect(screen.queryByText(t("chat.welcomePlain"))).toBeNull();
});

test("a restored type appearance still passes the chip's color/icon check at render time", () => {
  store("p1", {
    history: [{ role: "assistant", content: "see #5", at: 1 }],
    refs: [{ id: 5, title: "Error", type: "Bug", state: "New" }],
    types: [
      {
        name: "Bug",
        color: "red;background:url(https://evil.example/x)",
        iconDataUri: "https://evil.example/x.svg",
        states: { New: "url(https://evil.example/y)" },
      },
    ],
  });
  const { container } = render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} projectId="p1" />);
  const chip = container.querySelector(".chat-log .wi-chip") as HTMLElement;
  expect(chip).toBeTruthy();
  expect(chip.querySelector("img")).toBeNull();
  expect(chip.querySelector(".wi-chip-dot")).toBeNull();
  expect(container.innerHTML).not.toContain("evil.example");
});

test("the chat is saved (debounced) when the response is done, and not while the stream is running", async () => {
  const g = gated();
  render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} projectId="p1" now={() => TODAY_0905} />);
  ask("hi");
  g.push({ type: "delta", text: "partial" });
  await screen.findByText("partial");
  await new Promise((r) => setTimeout(r, 400));
  expect(stored("p1")).toBeNull();
  g.push({ type: "delta", text: " answer" });
  g.push({ type: "done" });
  g.finish();
  await screen.findByText("partial answer");
  // Debounce: not right away…
  expect(stored("p1")).toBeNull();
  // …but shortly after.
  await waitFor(() => expect(stored("p1")).toContain("partial answer"));
  const parsed = JSON.parse(stored("p1")!) as { history: { at: number }[] };
  expect(parsed.history.map((h) => h.at)).toEqual([TODAY_0905, TODAY_0905]);
});

test("a stopped response is saved with what has arrived", async () => {
  const g = gated();
  let clock = 0;
  render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} projectId="p1" now={() => clock} />);
  ask("hi");
  g.push({ type: "delta", text: "in part" });
  await screen.findByText("in part");
  clock += 1000;
  fireEvent.click(screen.getByText(t("chat.stop")));
  await waitFor(() => expect(stored("p1")).toContain("in part"));
});

test("an untouched field proposal is saved as its chunk and restored (the user's decision 2026-10-20)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "here's a suggestion" };
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "SECRET-PROPOSAL" } };
    yield { type: "done" };
  }
  const first = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" />);
  await submit("hi");
  await screen.findByText(isCardTitle);
  await waitFor(() => expect(stored("p1")).toContain("here's a suggestion"));
  await waitFor(() => expect(stored("p1")).toContain("SECRET-PROPOSAL"));
  first.unmount();
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" />);
  expect(screen.getByText("here's a suggestion")).toBeTruthy();
  await screen.findByText(isCardTitle);
});

test("New conversation clears the saved chat", async () => {
  store("p1", { history: [{ role: "user", content: "old", at: 1 }], refs: [], types: [] });
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} projectId="p1" />);
  fireEvent.click(screen.getByText(t("chat.newConversation")));
  expect(stored("p1")).toBeNull();
  await waitFor(() => expect(screen.queryByText("old")).toBeNull());
  await new Promise((r) => setTimeout(r, 400));
  expect(stored("p1")).toBeNull();
});

test("storage that throws: the chat works anyway, without persistence", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("SecurityError");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceededError");
  });
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "works" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" />);
  await submit("hi");
  await screen.findByText("works");
  await new Promise((r) => setTimeout(r, 400));
  expect(screen.getByText("works")).toBeTruthy();
});

test("a corrupt saved chat is ignored — an empty chat with the welcome and starters", () => {
  sessionStorage.setItem(chatStorageKey("p1"), "{broken");
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} projectId="p1" />);
  expect(screen.getByText(t("chat.welcomePlain"))).toBeTruthy();
  expect(screen.getByText(t("chat.starterSprint"))).toBeTruthy();
});

test("without projectId nothing is saved", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  await submit("hi");
  await screen.findByText("answer");
  await new Promise((r) => setTimeout(r, 400));
  expect(sessionStorage.length).toBe(0);
});

// Deterministic: a one-minute debounce means only
// pagehide/the send can have saved, regardless of when Preact runs the effects.
const LONG_DELAY = 60_000;

test("pagehide (the iframe unloads) saves the latest state right away", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "just finished" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" saveDelayMs={LONG_DELAY} />);
  await submit("hi");
  await screen.findByText("just finished");
  await waitFor(() => expect(screen.getByText(t("chat.send"))).toBeTruthy());
  expect(stored("p1")).toBeNull();
  window.dispatchEvent(new Event("pagehide"));
  expect(stored("p1")).toContain("just finished");
  expect(stored("p1")).not.toContain("interrupted");
});

test("navigation mid-stream: the question and the partial response are saved, and shown as interrupted after restore", async () => {
  const g = gated();
  const first = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} projectId="p1" saveDelayMs={LONG_DELAY} />);
  ask("which iteration?");
  g.push({ type: "delta", text: "The work item is in" });
  await screen.findByText("The work item is in");
  window.dispatchEvent(new Event("pagehide"));
  const raw = stored("p1")!;
  expect(raw).toContain("which iteration?");
  expect(raw).toContain("The work item is in");
  first.unmount();

  const run = vi.fn();
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" />);
  expect(screen.getByText("which iteration?")).toBeTruthy();
  expect(screen.getByText("The work item is in")).toBeTruthy();
  expect(screen.getByText(t("chat.interrupted"))).toBeTruthy();
  expect(run).not.toHaveBeenCalled();
});

test("navigation before the first delta: the question is saved and marked interrupted", async () => {
  const g = gated();
  const first = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} projectId="p1" saveDelayMs={LONG_DELAY} />);
  ask("are you there?");
  await screen.findByTestId("chat-sending");
  window.dispatchEvent(new Event("pagehide"));
  first.unmount();
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} projectId="p1" />);
  expect(screen.getByText("are you there?")).toBeTruthy();
  expect(screen.getByText(t("chat.interrupted"))).toBeTruthy();
});

test("a new send within the debounce doesn't throw away the save of the previous finished response", async () => {
  let turn = 0;
  const g = gated();
  const run = (m: ChatTurn[], s: AbortSignal) => {
    turn++;
    if (turn === 1) {
      return (async function* (): AsyncIterable<SseChunk> {
        yield { type: "delta", text: "finished answer" };
        yield { type: "done" };
      })();
    }
    return g.run(m, s);
  };
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" saveDelayMs={LONG_DELAY} />);
  ask("one");
  await screen.findByText("finished answer");
  await waitFor(() => expect(screen.getByText(t("chat.send"))).toBeTruthy());
  expect(stored("p1")).toBeNull();
  ask("two");
  expect(stored("p1")).toContain("finished answer");
  g.finish();
});

// --- create work items via approval cards ---

const createProposalChunk: SseChunk = {
  type: "create-proposal",
  createProposal: { type: "Task", title: "Secret new task", parentId: 2 },
};

test("a create-proposal chunk shows a create card; Create calls onCreateWorkItem with the proposal", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield createProposalChunk;
    yield { type: "delta", text: "The suggestion must be approved." };
    yield { type: "done" };
  }
  const onCreateWorkItem = vi.fn(async () => ({ id: 77, title: "Secret new task", type: "Task", state: "New" }));
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} />);
  ask("create a task under #2");
  await screen.findByText(t("chat.createTitle"));
  expect(onCreateWorkItem).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await screen.findByText(t("chat.created"));
  expect(onCreateWorkItem).toHaveBeenCalledTimes(1);
  expect(onCreateWorkItem).toHaveBeenCalledWith({ type: "Task", title: "Secret new task", parentId: 2 });
});

test("the create card's pickers get the conversation's known paths and the project's tree (loadPaths)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "paths", paths: [{ kind: "iteration", path: "P\\S1" }, { kind: "area", path: "P\\Web" }] };
    yield createProposalChunk;
    yield { type: "done" };
  }
  const loadPaths = vi.fn(async (kind: "iteration" | "area") =>
    kind === "iteration" ? { paths: ["P", "P\\S2"], current: "P\\S2" } : { paths: ["P"] },
  );
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} loadPaths={loadPaths} />);
  ask("create");
  // The row's sprint chip opens its picker (K3).
  fireEvent.click(await screen.findByRole("button", { name: /^Sprint:/ }));
  const box = screen.getByRole("combobox", { name: t("chat.createIteration") });
  await waitFor(() => {
    fireEvent.keyDown(box, { key: "ArrowDown" });
    const values = screen.getAllByRole("option").map((o) => o.textContent);
    expect(values).toEqual(["P\\S2", "P", "P\\S1", tc("chat.pathDefault")]);
  });
  expect(loadPaths).toHaveBeenCalledWith("area");
});

test("the create card's chips (K3): the sprint's last segment with the full path for screen readers; the root iteration is 'No sprint'", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "paths", paths: [{ kind: "iteration", path: "Tailspin\\Sprint 7" }] };
    yield { type: "create-proposal", createProposal: { type: "Task", title: "New", iterationPath: "Tailspin\\Sprint 7", areaPath: "Tailspin" } };
    yield { type: "create-proposal", createProposal: { type: "Task", title: "Root", iterationPath: "Tailspin" } };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} pathUrl={urlForPath} />);
  ask("create");
  await waitFor(() => expect(document.querySelectorAll(".batch-row")).toHaveLength(2));
  const sprint = screen.getAllByRole("button", { name: /^Sprint:/ })[0]!;
  expect(sprint.textContent).toBe("Sprint: Sprint 7Tailspin\\Sprint 7");
  expect(sprint.querySelector(".sr-only")?.textContent).toBe("Tailspin\\Sprint 7");
  // The chip is a button that opens the picker, not a link.
  expect(sprint.querySelector("a")).toBeNull();
  const chips = [...document.querySelectorAll(".batch-row .batch-chip")];
  expect(chips[1]?.textContent).toBe("Area: Tailspin");
  expect(chips[2]?.textContent).toContain(`Sprint: ${tc("chat.noSprint")}`);
});

test("three create-proposals in the same response give one card with three rows; two responses give two cards", async () => {
  let turn = 0;
  const run = () => {
    const n = ++turn;
    return (async function* (): AsyncIterable<SseChunk> {
      const titles = n === 1 ? ["One", "Two", "Three"] : ["Four"];
      for (const title of titles) yield { type: "create-proposal", createProposal: { type: "Task", title } };
      yield { type: "delta", text: `answer${n}` };
      yield { type: "done" };
    })();
  };
  const onCreateWorkItem = vi.fn(() => new Promise<never>(() => {}));
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} />);
  ask("create three");
  await screen.findByText("answer1");
  await waitFor(() => expect(container.querySelectorAll(".create-batch")).toHaveLength(1));
  expect(container.querySelectorAll(".create-batch .batch-row")).toHaveLength(3);
  screen.getByRole("button", { name: "Create 3" });
  // A card that is creating survives the next send; a new response gives a new card.
  fireEvent.click(screen.getByRole("button", { name: "Create 3" }));
  await waitFor(() => expect(onCreateWorkItem).toHaveBeenCalledOnce());
  ask("one more");
  await screen.findByText("answer2");
  await waitFor(() => expect(container.querySelectorAll(".create-batch")).toHaveLength(2));
});

test("without onCreateWorkItem no create card is shown", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield createProposalChunk;
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("create");
  await screen.findByText("answer");
  expect(screen.queryByText(t("chat.createTitle"))).toBeNull();
});

test("the new work item is added to the refs map, so #id in later responses becomes a chip", async () => {
  let turn = 0;
  const run = () => {
    turn++;
    return (async function* (): AsyncIterable<SseChunk> {
      if (turn === 1) yield createProposalChunk;
      else yield { type: "delta", text: "Done: #77" };
      yield { type: "done" };
    })();
  };
  const onCreateWorkItem = vi.fn(async () => ({ id: 77, title: "Secret new task", type: "Task", state: "New" }));
  const { container } = render(
    <ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} />,
  );
  ask("create");
  await screen.findByText(t("chat.createTitle"));
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await screen.findByText(t("chat.created"));
  await waitFor(() => expect(screen.getByText(t("chat.send"))).toBeTruthy());
  ask("thanks");
  await waitFor(() => expect(container.querySelector(".bubble-md .wi-chip")?.textContent).toContain("Secret new task"));
});

test("an untouched create proposal is saved (sessionStorage) while the card is untouched", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield createProposalChunk;
    yield { type: "delta", text: "Approve the card." };
    yield { type: "done" };
  }
  render(
    <ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} projectId="p1" saveDelayMs={0} />,
  );
  ask("create");
  await screen.findByText(t("chat.createTitle"));
  await waitFor(() => expect(stored("p1")).toContain("Approve the card."));
  window.dispatchEvent(new Event("pagehide"));
  expect(stored("p1")).toContain("Secret new task");
});

test("late create-proposal chunks from a stopped response are ignored", async () => {
  const g = gated();
  const run = (m: ChatTurn[], s: AbortSignal) =>
    (async function* (): AsyncIterable<SseChunk> {
      for await (const c of g.run(m, s)) yield c;
      yield createProposalChunk;
    })();
  let clock = 10_000;
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} now={() => clock} />);
  ask("create");
  await screen.findByTestId("chat-sending");
  clock += 1000; // past the double-click guard on Stop
  fireEvent.click(screen.getByText(t("chat.stop")));
  await waitFor(() => expect(screen.getByText(t("chat.stopped"))).toBeTruthy());
  g.finish();
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(t("chat.createTitle"))).toBeNull();
});

// --- Append mode in the field card, kept create cards ---

test("a field card in append mode (field-append chunk) shows the 'Append' badge and only the addition", async () => {
  const onApproveProposal = vi.fn(async () => {});
  async function* run(): AsyncIterable<SseChunk> {
    yield {
      type: "field-append",
      proposal: { workItemId: 2, field: "System.Description", addition: "Anna was here" },
    };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("append");
  await screen.findByText(isCardTitle);
  expect(screen.getByText(t("chat.modeAppend"))).toBeTruthy();
  expect(screen.getByText("Anna was here")).toBeTruthy();
  fireEvent.click(screen.getByText(t("preview.approve")));
  await waitFor(() =>
    expect(onApproveProposal).toHaveBeenCalledWith({
      workItemId: 2,
      field: "System.Description",
      newValue: "Anna was here",
      mode: "append",
    }),
  );
});

test("the response's text doesn't show the proposal's criteria a second time (the card shows them); older responses aren't touched", async () => {
  const criteria = "- Given the report is empty\n- When the user chooses Export\n- Then a message is shown";
  let reply = 0;
  async function* run(): AsyncIterable<SseChunk> {
    reply++;
    yield { type: "delta", text: `Answer ${reply}.\n\nError cases:\n${criteria}\n\nApprove the card to save.` };
    if (reply === 2) {
      yield { type: "field-append", proposal: { workItemId: 4, field: "Microsoft.VSTS.Common.AcceptanceCriteria", addition: criteria } };
    }
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn(async () => {})} />);
  ask("which error cases are there?");
  await screen.findByText(/Answer 1/);
  ask("add error cases");
  await screen.findByText(isCardTitle);
  const bubbles = () => [...document.querySelectorAll(".bubble-md")].map((b) => b.textContent ?? "");
  await waitFor(() => expect(bubbles()[1]).not.toContain("Given the report is empty"));
  expect(bubbles()[1]).not.toContain("Error cases:");
  expect(bubbles()[1]).toContain("Answer 2.");
  expect(bubbles()[1]).toContain("Approve the card to save.");
  expect(bubbles()[0]).toContain("Error cases:");
  expect(bubbles()[0]).toContain("Given the report is empty");
});

test("a field card in replace mode says the whole field is replaced and the current content is removed (G1)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 2, field: "System.Description", newValue: "new" } };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("change");
  await screen.findByText(isCardTitle);
  expect(screen.queryByText(t("chat.modeAppend"))).toBeNull();
  expect(screen.getByText(t("chat.modeReplace"))).toBeTruthy();
  expect(screen.getByText("Description on")).toBeTruthy();
  const muted = screen.getByText("The current content will be removed.");
  expect(muted.className).toContain("proposal-note");
  // The reference name is no longer shown — only the field's display name.
  expect(screen.queryByText(/System\.Description/)).toBeNull();
});

test("a field card in replace mode for acceptance criteria uses the field's display name (G1)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield {
      type: "proposal",
      proposal: { workItemId: 2, field: "Microsoft.VSTS.Common.AcceptanceCriteria", newValue: "new" },
    };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("change");
  expect(await screen.findByText("Acceptance criteria on")).toBeTruthy();
});

test("a new send keeps a create card that is creating and an untouched one (phase D)", async () => {
  let turn = 0;
  const run = () => {
    const n = ++turn;
    return (async function* (): AsyncIterable<SseChunk> {
      if (n <= 2) yield { type: "create-proposal", createProposal: { type: "Task", title: n === 1 ? "In progress" : "Untouched" } };
      yield { type: "delta", text: `answer${n}` };
      yield { type: "done" };
    })();
  };
  const onCreateWorkItem = vi.fn(() => new Promise<never>(() => {}));
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} />);
  // A row being created shows its title as text; an untouched row as the in-place title field.
  const titles = () =>
    [...container.querySelectorAll(".batch-row-title, .batch-title-input")].map((el) => (el instanceof HTMLInputElement ? el.value : el.textContent));
  ask("create");
  await screen.findByText("answer1");
  await waitFor(() => expect(titles()).toEqual(["In progress"]));
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await waitFor(() => expect(onCreateWorkItem).toHaveBeenCalledOnce());
  ask("next");
  await screen.findByText("answer2");
  await waitFor(() => expect(titles()).toEqual(["In progress", "Untouched"]));
  ask("third");
  await screen.findByText("answer3");
  // Phase D: both stay (the untouched one isn't replaced: the third answer brings no new create suggestion).
  expect(titles()).toEqual(["In progress", "Untouched"]);
});

test("a create that finishes after New conversation doesn't add its ref to the new one", async () => {
  let resolveCreate!: (r: { id: number; title: string; type: string; state: string }) => void;
  let turn = 0;
  const run = () => {
    turn++;
    const n = turn;
    return (async function* (): AsyncIterable<SseChunk> {
      if (n === 1) yield { type: "create-proposal", createProposal: { type: "Task", title: "Old task" } };
      else yield { type: "delta", text: "See #77" };
      yield { type: "done" };
    })();
  };
  const onCreateWorkItem = vi.fn(() => new Promise<{ id: number; title: string; type: string; state: string }>((r) => (resolveCreate = r)));
  const { container } = render(
    <ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} />,
  );
  ask("create");
  await screen.findByText(t("chat.createTitle"));
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await waitFor(() => expect(onCreateWorkItem).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByText(t("chat.newConversation")));
  resolveCreate({ id: 77, title: "Old task", type: "Task", state: "New" });
  await new Promise((r) => setTimeout(r, 10));
  ask("what happened?");
  await screen.findByText(/See/);
  expect(container.querySelector(".wi-chip")).toBeNull();
});

// --- Field cards: append, mode checks and trace turns ---

import { applyFieldProposal } from "../api/remote-field-writer";

const created77 = { id: 77, title: "Secret new task", type: "Task", state: "New" };

test("field-append is applied by reading the live value and then writing (G2)", async () => {
  const rw = {
    readField: vi.fn(async () => ({ value: "<p>old</p>", rev: 4 })),
    readRev: vi.fn(async () => 4),
    setFieldValue: vi.fn(async () => {}),
  };
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "field-append", proposal: { workItemId: 2, field: "System.Description", addition: "new line" } };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={(p) => applyFieldProposal(p, rw)} />);
  ask("append");
  await screen.findByText(t("chat.modeAppend"));
  fireEvent.click(screen.getByText(t("preview.approve")));
  await screen.findByText(/^✓ /);
  expect(rw.readField).toHaveBeenCalledWith(2, "System.Description");
  expect(rw.setFieldValue).toHaveBeenCalledWith(2, "System.Description", "<p>old</p><br>new line", 4);
  expect(rw.readField.mock.invocationCallOrder[0]).toBeLessThan(rw.setFieldValue.mock.invocationCallOrder[0]!);
});

test("a proposal chunk with a mode other than replace (version mismatch) isn't shown and never written (G2)", async () => {
  const onApproveProposal = vi.fn(async () => {});
  async function* run(): AsyncIterable<SseChunk> {
    yield {
      type: "proposal",
      proposal: { workItemId: 2, field: "System.Description", newValue: "x", mode: "append" } as never,
    };
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("append");
  await screen.findByText("answer");
  expect(screen.queryByText(isCardTitle)).toBeNull();
});

test("a successful create adds a turn 'Created #<id> <title>.' to the history sent to the engine", async () => {
  const seen: ChatTurn[][] = [];
  let turn = 0;
  const run = (m: ChatTurn[]) => {
    seen.push(m);
    turn++;
    const n = turn;
    return (async function* (): AsyncIterable<SseChunk> {
      if (n === 1) yield createProposalChunk;
      yield { type: "delta", text: `answer${n}` };
      yield { type: "done" };
    })();
  };
  const { container } = render(
    <ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn(async () => created77)} />,
  );
  ask("create");
  await screen.findByText("answer1");
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await screen.findByText(t("chat.created"));
  // #77 becomes a chip (ref from the create) — the text before it is "Created ".
  await waitFor(() =>
    expect(
      [...container.querySelectorAll(".msg-outcome")].some(
        (b) => b.textContent?.startsWith("Created ") && b.querySelector(".wi-chip"),
      ),
    ).toBe(true),
  );
  ask("thanks");
  await screen.findByText("answer2");
  expect(seen[1]).toEqual([
    { role: "user", content: "create" },
    { role: "assistant", content: "answer1" },
    { role: "assistant", content: "Created #77 Secret new task.", trace: true },
    { role: "user", content: "thanks" },
  ]);
});

test.each([
  [
    "replace",
    { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new" } } as SseChunk,
    "Updated the description on #7.",
  ],
  [
    "append",
    { type: "field-append", proposal: { workItemId: 7, field: "Microsoft.VSTS.TCM.ReproSteps", addition: "step" } } as SseChunk,
    "Added text to the repro steps on #7.",
  ],
])("a successful field change (%s) adds a trace turn to the history (G3)", async (_n, chunk, expected) => {
  const seen: ChatTurn[][] = [];
  const run = (m: ChatTurn[]) => {
    seen.push(m);
    return (async function* (): AsyncIterable<SseChunk> {
      if (seen.length === 1) yield chunk;
      yield { type: "delta", text: `answer${seen.length}` };
      yield { type: "done" };
    })();
  };
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn(async () => {})} />);
  ask("change");
  await screen.findByText("answer1");
  fireEvent.click(screen.getByText(t("preview.approve")));
  await screen.findByText(/^✓ /);
  await screen.findByText(expected);
  ask("thanks");
  await screen.findByText("answer2");
  expect(seen[1]![2]).toEqual({ role: "assistant", content: expected, trace: true });
});

test("a failed write or failed create adds no trace turn (G3)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new" } };
    yield createProposalChunk;
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  const { container } = render(
    <ChatPanel
      store={chatStore}
      run={run}
      onApproveProposal={vi.fn(async () => {
        throw new Error("couldn't write the field (500)");
      })}
      onCreateWorkItem={vi.fn(async () => {
        throw new Error("denied");
      })}
    />,
  );
  ask("do things");
  await screen.findByText("answer");
  fireEvent.click(screen.getByText(t("preview.approve")));
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await screen.findByText("couldn't write the field (500)");
  await screen.findByText("denied");
  // Only the response (the proposal cards are also assistant messages but not turns; there's no trace line)
  expect(container.querySelectorAll('.msg[data-role="assistant"]:not(.proposal-msg)')).toHaveLength(1);
  expect(container.querySelector(".msg-trace")).toBeNull();
});

test("the trace turn survives save and restore and then shows as a chip (G3)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield createProposalChunk;
    yield { type: "delta", text: "Approve the card." };
    yield { type: "done" };
  }
  const first = render(
    <ChatPanel
      store={chatStore}
      run={run}
      onApproveProposal={vi.fn()}
      onCreateWorkItem={vi.fn(async () => created77)}
      projectId="p1"
      saveDelayMs={0}
    />,
  );
  ask("create");
  await screen.findByText("Approve the card.");
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await screen.findByText(t("chat.created"));
  await waitFor(() => expect(stored("p1")).toContain("Created #77 Secret new task."));
  first.unmount();

  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} projectId="p1" />);
  // Phase D: restored, the card comes back with its status and a chip to the new item; its outcome line stays hidden.
  const line = [...container.querySelectorAll(".msg-outcome")].find((b) => b.textContent?.startsWith("Created"));
  expect(line?.closest(".msg")?.hasAttribute("hidden")).toBe(true);
  const status = await waitFor(() => {
    const el = container.querySelector(".card-status");
    expect(el).not.toBeNull();
    return el!;
  });
  expect(status.querySelector(".wi-chip")?.textContent).toContain("Secret new task");
});

test("a trace turn arriving mid-response isn't overwritten by later deltas (G3)", async () => {
  const g = gated();
  let resolveApply!: () => void;
  const onApproveProposal = vi.fn(() => new Promise<void>((r) => (resolveApply = r)));
  const { container } = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={onApproveProposal} />);
  ask("change");
  g.push({ type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new" } });
  g.push({ type: "delta", text: "Here is" });
  await screen.findByText("Here is");
  fireEvent.click(screen.getByText(t("preview.approve")));
  resolveApply();
  await screen.findByText("Updated the description on #7.");
  g.push({ type: "delta", text: " the suggestion" });
  await screen.findByText("Here is the suggestion");
  g.finish();
  await waitFor(() => expect(screen.getByText(t("chat.send"))).toBeTruthy());
  const texts = [...container.querySelectorAll(".bubble-md, .msg-outcome")].map((b) => b.textContent);
  expect(texts).toContain("Updated the description on #7.");
  expect(texts).toContain("Here is the suggestion");
});

// --- a trace mid-response — the streaming turn is tracked by identity, not "the last turn" ---

test("a trace turn before the first delta: the typing indicator stays until the response starts", async () => {
  const g = gated();
  render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn(async () => {})} />);
  ask("change");
  g.push({ type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new" } });
  fireEvent.click(await screen.findByText(t("preview.approve")));
  await screen.findByText("Updated the description on #7.");
  expect(screen.getByTestId("chat-typing")).toBeTruthy();
  g.push({ type: "delta", text: "Done" });
  await screen.findByText("Done");
  expect(screen.queryByTestId("chat-typing")).toBeNull();
  g.finish();
});

test("a trace turn after the response turn during the stream: the response keeps streaming in place; copy only on the finished response", async () => {
  const g = gated();
  const { container } = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn(async () => {})} />);
  ask("change");
  g.push({ type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new" } });
  g.push({ type: "delta", text: "Here is" });
  await screen.findByText("Here is");
  fireEvent.click(screen.getByText(t("preview.approve")));
  await screen.findByText("Updated the description on #7.");
  const copyIn = (text: string) =>
    [...container.querySelectorAll(".bubble-col")]
      .find((c) => c.querySelector(".bubble-md")?.textContent === text)
      ?.querySelector(`[aria-label="${t("chat.copy")}"]`) ?? null;
  // The outcome line is compact (no copy); the streaming response has no copy yet.
  expect(screen.getByText("Updated the description on #7.").closest(".msg-outcome")).not.toBeNull();
  expect(copyIn("Here is")).toBeNull();
  g.push({ type: "delta", text: " the suggestion" });
  g.finish();
  await waitFor(() => expect(copyIn("Here is the suggestion")).not.toBeNull());
});

test("a field card being applied and an untouched one both stay on the next send (G8, phase D)", async () => {
  let turn = 0;
  const run = () => {
    turn++;
    const n = turn;
    return (async function* (): AsyncIterable<SseChunk> {
      if (n === 1) {
        yield { type: "proposal", proposal: { workItemId: 1, field: "System.Description", newValue: "running" } };
        yield { type: "proposal", proposal: { workItemId: 2, field: "System.Description", newValue: "untouched" } };
      }
      yield { type: "delta", text: `answer${n}` };
      yield { type: "done" };
    })();
  };
  const onApproveProposal = vi.fn(() => new Promise<void>(() => {}));
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("two suggestions");
  await screen.findByText("answer1");
  fireEvent.click(screen.getAllByText(t("preview.approve"))[0]!);
  await waitFor(() => expect(onApproveProposal).toHaveBeenCalledOnce());
  ask("next");
  await screen.findByText("answer2");
  expect(screen.getByText("running")).toBeTruthy();
  expect(screen.getByText("untouched")).toBeTruthy();
});

test("Apply on the field card applies exactly once even on a double click (G8)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "x" } };
    yield { type: "done" };
  }
  const onApproveProposal = vi.fn(() => new Promise<void>(() => {}));
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("change");
  await screen.findByText(isCardTitle);
  const approveBtn = screen.getByText(t("preview.approve")) as HTMLButtonElement;
  // Two clicks in the same tick — before Preact has rerendered the button as disabled.
  approveBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  approveBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await waitFor(() => expect(approveBtn.disabled).toBe(true));
  expect(onApproveProposal).toHaveBeenCalledTimes(1);
});

test("New conversation is disabled while a field change is being applied (G8)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "x" } };
    yield { type: "done" };
  }
  let resolveApply!: () => void;
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={() => new Promise<void>((r) => (resolveApply = r))} />);
  ask("change");
  await screen.findByText(isCardTitle);
  const newConv = () => screen.getByText(t("chat.newConversation")) as HTMLButtonElement;
  await waitFor(() => expect(newConv().disabled).toBe(false));
  fireEvent.click(screen.getByText(t("preview.approve")));
  await waitFor(() => expect(newConv().disabled).toBe(true));
  resolveApply();
  await screen.findByText(/^✓ /);
  expect(newConv().disabled).toBe(false);
});

test("New conversation is disabled while a work item is being created (G8)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield createProposalChunk;
    yield { type: "done" };
  }
  let resolveCreate!: (r: typeof created77) => void;
  render(
    <ChatPanel
      store={chatStore}
      run={run}
      onApproveProposal={vi.fn()}
      onCreateWorkItem={() => new Promise((r) => (resolveCreate = r))}
    />,
  );
  ask("create");
  await screen.findByText(t("chat.createTitle"));
  const newConv = () => screen.getByText(t("chat.newConversation")) as HTMLButtonElement;
  await waitFor(() => expect(newConv().disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await waitFor(() => expect(newConv().disabled).toBe(true));
  resolveCreate(created77);
  await screen.findByText(t("chat.created"));
  expect(newConv().disabled).toBe(false);
});

// --- indicator for Project context ---

const pillName = () => screen.queryByRole("button", { name: t("chat.contextActive") });

test("the Project context pill only shows when meta says contextActive, with an explanatory title", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "meta", contextActive: true };
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  expect(pillName()).toBeNull();
  await submit("hi");
  const pill = await screen.findByRole("button", { name: t("chat.contextActive") });
  expect(pill.getAttribute("title")).toBe(t("chat.contextActiveTitle"));
  expect(pill.textContent).toContain(t("chat.contextPill"));
});

test("the pill shows right away, before the first send, when the hub says there's context", () => {
  render(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} hasProjectContext />);
  expect(pillName()).not.toBeNull();
});

test("the pill follows hasProjectContext when the Project context tab saves", async () => {
  const { rerender } = render(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} hasProjectContext={false} />);
  expect(pillName()).toBeNull();
  rerender(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} hasProjectContext />);
  await waitFor(() => expect(pillName()).not.toBeNull());
  rerender(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} hasProjectContext={false} />);
  await waitFor(() => expect(pillName()).toBeNull());
});

test("meta overrides the hub's value after each response", async () => {
  let ctx = false;
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "meta", contextActive: ctx };
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} hasProjectContext />);
  expect(pillName()).not.toBeNull();
  await submit("one");
  await waitFor(() => expect(pillName()).toBeNull());
  await waitFor(() => expect(screen.queryByTestId("chat-sending")).toBeNull());
  ctx = true;
  await submit("two");
  await waitFor(() => expect(pillName()).not.toBeNull());
});

test("the pill isn't saved in sessionStorage and returns to the hub's value on New conversation", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "meta", contextActive: true };
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" />);
  await submit("hi");
  await screen.findByRole("button", { name: t("chat.contextActive") });
  await waitFor(() => expect(stored("p1")).toContain("answer"));
  expect(stored("p1")).not.toContain("contextActive");
  fireEvent.click(screen.getByText(t("chat.newConversation")));
  await waitFor(() => expect(pillName()).toBeNull());
});

test("a click on the pill calls onOpenContext", () => {
  const onOpenContext = vi.fn();
  render(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} hasProjectContext onOpenContext={onOpenContext} />);
  fireEvent.click(screen.getByRole("button", { name: t("chat.contextActive") }));
  expect(onOpenContext).toHaveBeenCalledTimes(1);
});

function metaRun(model: unknown): () => AsyncIterable<SseChunk> {
  return async function* () {
    yield { type: "meta", contextActive: false, model } as SseChunk;
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  };
}
const modelLabel = () => screen.queryByTestId("chat-model");

test("the model label is hidden before the first meta", () => {
  render(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} />);
  expect(modelLabel()).toBeNull();
});

test("the model label shows a readable name and the full ID in the title", async () => {
  render(<ChatPanel store={chatStore} run={metaRun("openai/gpt-4.1")} onApproveProposal={vi.fn()} />);
  await submit("hi");
  const label = await screen.findByTestId("chat-model");
  expect(label.textContent).toBe("GPT-4.1");
  expect(label.getAttribute("title")).toBe("openai/gpt-4.1");
});

test("an unknown model ID shows the part after the last slash", async () => {
  render(<ChatPanel store={chatStore} run={metaRun("meta/llama-3-70b")} onApproveProposal={vi.fn()} />);
  await submit("hi");
  expect((await screen.findByTestId("chat-model")).textContent).toBe("llama-3-70b");
});

test("an invalid model field (not a string, empty, over 120 characters) is ignored", async () => {
  for (const bad of [42, "", "x".repeat(121)]) {
    const { unmount } = render(<ChatPanel store={chatStore} run={metaRun(bad)} onApproveProposal={vi.fn()} />);
    await submit("hi");
    await screen.findByText("answer");
    expect(modelLabel()).toBeNull();
    unmount();
  }
});

test("initialModel from the hub shows before the first response", () => {
  render(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} initialModel="gpt-4o-mini" />);
  expect(screen.getByTestId("chat-model").textContent).toBe("GPT-4o mini");
});

test("a blank initialModel counts as unset and gives no label", () => {
  render(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} initialModel="   " />);
  expect(screen.queryByTestId("chat-model")).toBeNull();
});

test("the toolbar is at the top of the chat and the old row above the input is gone", () => {
  const { container } = render(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} />);
  const box = container.querySelector(".chat-box")!;
  expect(box.firstElementChild?.classList.contains("chat-toolbar")).toBe(true);
  expect(box.querySelectorAll(".chat-toolbar")).toHaveLength(1);
  // The input sits in the composer at the bottom, not right after the toolbar.
  expect(container.querySelector(".chat-input-row")!.parentElement?.classList.contains("chat-composer")).toBe(true);
  expect(box.lastElementChild?.classList.contains("chat-composer")).toBe(true);
});

test("New conversation is a button with an icon (aria-hidden) and text", () => {
  render(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} />);
  const btn = screen.getByText(t("chat.newConversation")) as HTMLButtonElement;
  expect(btn.tagName).toBe("BUTTON");
  expect(btn.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
});

// --- proposal cards as compact assistant messages ---

const replaceChunk: SseChunk = {
  type: "proposal",
  proposal: { workItemId: 7, field: "System.Description", newValue: "New sign-in flow 🦆" },
};

test("the field card is part of the assistant's turn (no avatar of its own) with the heading 'AI suggestion · Description on #7' (K1)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield replaceChunk;
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  await submit("change");
  await screen.findByText(isCardTitle);
  const card = container.querySelector('.msg.proposal-msg[data-role="assistant"]');
  expect(card?.querySelector("img.msg-avatar")).toBeNull();
  expect(card?.querySelector("h3")?.textContent).toBe("AI suggestion · Description on #7");
});

test("Show current goes via onReadCurrent only on click", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield replaceChunk;
    yield { type: "done" };
  }
  const onReadCurrent = vi.fn(async () => "<p>old</p>");
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onReadCurrent={onReadCurrent} />);
  await submit("change");
  const show = await screen.findByRole("button", { name: t("chat.showCurrent") });
  expect(onReadCurrent).not.toHaveBeenCalled();
  fireEvent.click(show);
  const current = await screen.findByRole("group", { name: t("chat.currentLabel") });
  expect(current.textContent).toContain("old");
  expect(onReadCurrent).toHaveBeenCalledWith(7, "System.Description");
});

test("a failed write shows in the card (not as a chat error) and Apply can be retried", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield replaceChunk;
    yield { type: "done" };
  }
  const onApproveProposal = vi
    .fn<(p: unknown) => Promise<void>>()
    .mockRejectedValueOnce(new Error("couldn't write the field (500)"))
    .mockResolvedValueOnce(undefined);
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  await submit("change");
  await screen.findByText(isCardTitle);
  fireEvent.click(screen.getByText(t("preview.approve")));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toBe("couldn't write the field (500)");
  expect(container.querySelector(".proposal")?.contains(alert)).toBe(true);
  expect(screen.queryByTestId("chat-error")).toBeNull();
  await waitFor(() => expect((screen.getByText(t("preview.approve")) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByText(t("preview.approve")));
  await screen.findByText("✓ Description updated on");
  expect(onApproveProposal).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("an applied field card collapses to '✓ Description updated on #7'", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield replaceChunk;
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn(async () => {})} />);
  await submit("change");
  await screen.findByText(isCardTitle);
  fireEvent.click(screen.getByText(t("preview.approve")));
  await screen.findByText("✓ Description updated on");
  expect(container.querySelector(".proposal-done")?.textContent).toBe("✓ Description updated on #7");
  expect(screen.queryByText(t("preview.approve"))).toBeNull();
});

// --- The same card policy for field and create cards on a new send ---

test("on the next send every field card stays: being applied, applied, discarded and untouched (H3, phase D)", async () => {
  let turn = 0;
  const run = () => {
    const n = ++turn;
    return (async function* (): AsyncIterable<SseChunk> {
      if (n === 1) {
        for (const v of ["running", "applied", "discarded", "untouched"]) {
          yield { type: "proposal", proposal: { workItemId: 1, field: "System.Description", newValue: v } };
        }
      }
      yield { type: "delta", text: `answer${n}` };
      yield { type: "done" };
    })();
  };
  const onApproveProposal = vi
    .fn<(p: { newValue: string }) => Promise<void>>()
    .mockImplementation((p) => (p.newValue === "running" ? new Promise<void>(() => {}) : Promise.resolve()));
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("four suggestions");
  await screen.findByText("answer1");
  fireEvent.click(screen.getAllByText(t("preview.approve"))[0]!); // running (hangs)
  fireEvent.click(screen.getAllByText(t("preview.approve"))[1]!); // applied
  await screen.findByText(/^✓ /);
  fireEvent.click(screen.getAllByText(t("chat.reject"))[1]!); // discarded (the third button row: remaining idle)
  await waitFor(() => expect(screen.getByText(t("chat.proposalRejected"))).toBeTruthy());
  ask("next");
  await screen.findByText("answer2");
  // Phase D: every card stays — the running one, the applied and discarded ones with their status, the untouched one.
  for (const v of ["running", "applied", "discarded", "untouched"]) expect(screen.getByText(v)).toBeTruthy();
  expect(screen.getByText(/^✓ /)).toBeTruthy();
  expect(screen.getByText(tc("card.discarded"))).toBeTruthy();
  expect(screen.getAllByRole("button", { name: t("preview.approve") })).toHaveLength(2);
});

test("on the next send every create card stays: being created, created and discarded (H3, phase D)", async () => {
  let turn = 0;
  const titles = ["In progress", "Done", "Discarded"];
  const run = () => {
    const n = ++turn;
    return (async function* (): AsyncIterable<SseChunk> {
      if (n <= 3) yield { type: "create-proposal", createProposal: { type: "Task", title: titles[n - 1]! } };
      yield { type: "delta", text: `answer${n}` };
      yield { type: "done" };
    })();
  };
  const onCreateWorkItem = vi
    .fn<(p: { title: string }) => Promise<typeof created77>>()
    .mockImplementation((p) => (p.title === "In progress" ? new Promise(() => {}) : Promise.resolve({ ...created77, title: p.title })));
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} />);
  const cards = () => [...container.querySelectorAll(".create-batch")];
  const lastCard = () => within(cards().at(-1) as HTMLElement);
  ask("one");
  await screen.findByText("answer1");
  fireEvent.click(await lastCard().findByRole("button", { name: t("chat.create") })); // In progress (hangs)
  ask("two");
  await screen.findByText("answer2");
  fireEvent.click(await lastCard().findByRole("button", { name: t("chat.create") })); // Done
  await screen.findByText(new RegExp(`^${tc("card.applied")}`));
  ask("three");
  await screen.findByText("answer3");
  fireEvent.click(await lastCard().findByRole("button", { name: t("chat.reject") })); // Discarded
  await screen.findByText(tc("card.discarded"));
  ask("four");
  await screen.findByText("answer4");
  // Phase D: every card stays — the one being created, the created one and the discarded one, each with its status.
  const shown = [...container.querySelectorAll(".batch-row-title, .batch-title-input")].map((el) => (el instanceof HTMLInputElement ? el.value : el.textContent));
  expect(shown).toEqual(["In progress", "Done", "Discarded"]);
  expect(screen.getByText(new RegExp(`^${tc("card.applied")}`))).toBeTruthy();
  expect(screen.getByText(tc("card.discarded"))).toBeTruthy();
});

test("an invalid create-proposal chunk is ignored (no card, no crash)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "create-proposal", createProposal: { type: "Task" } as unknown as CreateProposal };
    yield { type: "create-proposal", createProposal: { type: "Task", title: "x", parentId: -3 } };
    yield { type: "delta", text: "finished" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} />);
  ask("create");
  await screen.findByText("finished");
  expect(screen.queryByText(t("chat.createTitle"))).toBeNull();
});

// ---- Links to iterations and areas ----

const urlForPath = (p: { kind: string; path: string }, team?: string) =>
  `https://ado/${p.kind}/${encodeURIComponent(p.path)}${team ? `?team=${encodeURIComponent(team)}` : ""}`;

test("a known iteration path becomes a link to the default team's board in a new tab, with icon and aria-label", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "paths", paths: [{ kind: "iteration", path: "Tailspin\\Iteration 1" }], defaultTeam: "Team A" };
    yield { type: "delta", text: "Nothing left in the sprint (Tailspin\\Iteration 1)." };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} pathUrl={urlForPath} />);
  ask("hi");
  const link = (await screen.findByRole("link", { name: "Sprint Tailspin\\Iteration 1 (opens in a new tab)" })) as HTMLAnchorElement;
  expect(link.href).toBe(urlForPath({ kind: "iteration", path: "Tailspin\\Iteration 1" }, "Team A"));
  expect(link.target).toBe("_blank");
  expect(link.rel).toBe("noopener noreferrer");
  expect(link.textContent).toBe("Tailspin\\Iteration 1");
  expect(link.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
});

test("paths accumulate over utterances; an area gets its own aria-label; without team → no team in the URL", async () => {
  const g = gated();
  render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} pathUrl={urlForPath} />);
  ask("hi");
  g.push({ type: "paths", paths: [{ kind: "iteration", path: "P\\S1" }] });
  g.push({ type: "paths", paths: [{ kind: "area", path: "P\\Web" }] });
  g.push({ type: "delta", text: "P\\S1 and P\\Web" });
  const area = (await screen.findByRole("link", { name: "Area P\\Web (opens in a new tab)" })) as HTMLAnchorElement;
  expect(area.href).toBe(urlForPath({ kind: "area", path: "P\\Web" }));
  const sprint = screen.getByRole("link", { name: "Sprint P\\S1 (opens in a new tab)" }) as HTMLAnchorElement;
  expect(sprint.href).toBe(urlForPath({ kind: "iteration", path: "P\\S1" }));
});

test("an unknown path in the model's text becomes no link", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "paths", paths: [{ kind: "area", path: "P\\Web" }] };
    yield { type: "delta", text: "See P\\Other" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} pathUrl={urlForPath} />);
  ask("hi");
  await screen.findByText("See P\\Other");
  expect(screen.queryByRole("link")).toBeNull();
});

test("invalid entries in the paths chunk are ignored", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "paths", paths: [{ kind: "sprint", path: "P\\Web" } as never, { kind: "area", path: "P\\Ok" }] };
    yield { type: "delta", text: "P\\Web P\\Ok" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} pathUrl={urlForPath} />);
  ask("hi");
  await screen.findByRole("link", { name: "Area P\\Ok (opens in a new tab)" });
  expect(screen.getAllByRole("link")).toHaveLength(1);
});

test("New conversation resets the paths and the team", async () => {
  const g = gated();
  render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} pathUrl={urlForPath} />);
  ask("hi");
  g.push({ type: "paths", paths: [{ kind: "iteration", path: "P\\S1" }], defaultTeam: "T" });
  g.push({ type: "delta", text: "P\\S1" });
  await screen.findByRole("link", { name: "Sprint P\\S1 (opens in a new tab)" });
  fireEvent.click(screen.getByText(t("chat.newConversation")));
  // Late chunks from the aborted stream don't end up in the new conversation.
  g.push({ type: "paths", paths: [{ kind: "area", path: "P\\Late" }] });
  // Let the old (aborted) consumer receive and discard the chunk.
  await new Promise((r) => setTimeout(r, 0));
  ask("P\\S1 and P\\Late");
  await screen.findByText("P\\S1 and P\\Late");
  expect(screen.queryByRole("link")).toBeNull();
});

test("paths and team are saved and restored with the chat", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "paths", paths: [{ kind: "iteration", path: "P\\S1" }], defaultTeam: "T" };
    yield { type: "delta", text: "P\\S1" };
    yield { type: "done" };
  }
  const first = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="pp" saveDelayMs={0} pathUrl={urlForPath} />);
  ask("hi");
  await screen.findByRole("link", { name: "Sprint P\\S1 (opens in a new tab)" });
  await waitFor(() => expect(sessionStorage.getItem("boardmate.chat.v1.pp")).toContain("P\\\\S1"));
  first.unmount();
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} projectId="pp" pathUrl={urlForPath} />);
  const link = (await screen.findByRole("link", { name: "Sprint P\\S1 (opens in a new tab)" })) as HTMLAnchorElement;
  expect(link.href).toBe(urlForPath({ kind: "iteration", path: "P\\S1" }, "T"));
  sessionStorage.clear();
});

test("without pathUrl known paths become plain text", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "paths", paths: [{ kind: "area", path: "P\\Web" }] };
    yield { type: "delta", text: "P\\Web" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  await screen.findByText("P\\Web");
  expect(screen.queryByRole("link")).toBeNull();
});

test("a pathUrl without a target (e.g. unknown project name) gives plain text, no link", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "paths", paths: [{ kind: "area", path: "P\\Web" }] };
    yield { type: "delta", text: "See P\\Web" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} pathUrl={() => undefined} />);
  ask("hi");
  await screen.findByText("See P\\Web");
  expect(screen.queryByRole("link")).toBeNull();
});

// ---- title, tags, state, priority ----

const tagChunk = (tag: string, op: string) =>
  ({ type: "field-tags", proposal: { workItemId: 7, tag, op } }) as unknown as SseChunk;

test.each([
  [
    "title replace",
    { type: "proposal", proposal: { workItemId: 7, field: "System.Title", newValue: "New" } } as SseChunk,
    "Changed Title on #7 to New.",
  ],
  [
    "title append",
    { type: "field-append", proposal: { workItemId: 7, field: "System.Title", addition: "123" } } as SseChunk,
    "Updated Title on #7.",
  ],
  ["tag add", tagChunk("Frontend", "add"), "Added tag Frontend to #7."],
  ["tag remove", tagChunk("Old", "remove"), "Removed tag Old from #7."],
  [
    "state",
    { type: "proposal", proposal: { workItemId: 7, field: "System.State", newValue: "Active", allowed: ["New", "Active"] } } as SseChunk,
    "Changed State on #7 to Active.",
  ],
  [
    "priority",
    { type: "proposal", proposal: { workItemId: 7, field: "Microsoft.VSTS.Common.Priority", newValue: "2" } } as SseChunk,
    "Changed Priority on #7 to 2.",
  ],
])("new field (%s): card, write only on Apply, and a trace turn in the history", async (_n, chunk, expected) => {
  const seen: ChatTurn[][] = [];
  const run = (m: ChatTurn[]) => {
    seen.push(m);
    return (async function* (): AsyncIterable<SseChunk> {
      if (seen.length === 1) yield chunk;
      yield { type: "delta", text: `answer${seen.length}` };
      yield { type: "done" };
    })();
  };
  const onApproveProposal = vi.fn(async () => {});
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("change");
  await screen.findByText("answer1");
  expect(onApproveProposal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(t("preview.approve")));
  await screen.findByText(expected);
  expect(onApproveProposal).toHaveBeenCalledOnce();
  ask("thanks");
  await screen.findByText("answer2");
  expect(seen[1]![2]).toEqual({ role: "assistant", content: expected, trace: true });
});

test("tag proposal: onApproveProposal gets the System.Tags field, the tag and the mode", async () => {
  const onApproveProposal = vi.fn(async () => {});
  async function* run(): AsyncIterable<SseChunk> {
    yield tagChunk("Frontend", "add");
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("tag");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  await waitFor(() =>
    expect(onApproveProposal).toHaveBeenCalledWith({ workItemId: 7, field: "System.Tags", newValue: "Frontend", mode: "add" }),
  );
});

test("a tag without effect: the card shows the error, no trace turn, and the card stays", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield tagChunk("Frontend", "add");
    yield { type: "done" };
  }
  const onApproveProposal = vi.fn(async () => {
    throw new Error("Tag Frontend is already on #7.");
  });
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("tag");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  expect((await screen.findByRole("alert")).textContent).toBe("Tag Frontend is already on #7.");
  expect(container.textContent).not.toContain("Added tag");
  expect(screen.getByText(t("preview.approve"))).toBeTruthy();
});

test("invalid proposals for the new fields give no card", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 1, field: "Microsoft.VSTS.Common.Priority", newValue: "9" } };
    yield { type: "proposal", proposal: { workItemId: 1, field: "System.Title", newValue: "x".repeat(256) } };
    yield { type: "proposal", proposal: { workItemId: 1, field: "System.Tags", newValue: "x" } };
    yield { type: "field-append", proposal: { workItemId: 1, field: "System.State", addition: "x" } };
    yield tagChunk("a;b", "add");
    yield tagChunk("x", "replace");
    yield { type: "field-tags", proposal: { workItemId: "1", tag: "x", op: "add" } } as unknown as SseChunk;
    yield { type: "proposal", proposal: { workItemId: 2, field: "System.Description", newValue: "y" } };
    yield { type: "delta", text: "finished" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  await screen.findByText("finished");
  expect(screen.getAllByText(t("preview.approve"))).toHaveLength(1);
});

test("state: allowed is cleaned (text only, at most 30) and chosen in a combobox; the choice is written", async () => {
  const allowed = [...Array.from({ length: 35 }, (_, i) => `S${i}`), 5, "<b>x</b>"];
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 1, field: "System.State", newValue: "S1", allowed } } as unknown as SseChunk;
    yield { type: "done" };
  }
  const onApproveProposal = vi.fn(async () => {});
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("hi");
  const box = await screen.findByRole("combobox");
  fireEvent.keyDown(box, { key: "ArrowDown" });
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(Array.from({ length: 30 }, (_, i) => `S${i}`));
  expect(container.querySelector(".proposal b")).toBeNull();
  fireEvent.mouseDown(screen.getByRole("option", { name: "S7" }));
  fireEvent.click(screen.getByText(t("preview.approve")));
  await waitFor(() => expect(onApproveProposal).toHaveBeenCalledWith(expect.objectContaining({ newValue: "S7" })));
});

// ---- assigned to ----

const assignChunk = (newValue: string, displayName?: unknown) =>
  ({
    type: "proposal",
    proposal: { workItemId: 7, field: "System.AssignedTo", newValue, ...(displayName !== undefined ? { displayName } : {}) },
  }) as unknown as SseChunk;

test.each([
  ["assign", assignChunk("asa@contoso.com", "Asa Oberg"), "Assigned #7 to Asa Oberg."],
  ["assign without displayName", assignChunk("asa@contoso.com"), "Assigned #7 to asa@contoso.com."],
  ["unassign", assignChunk(""), "Unassigned #7."],
])("assigned to (%s): card, write only on Apply, and a trace turn in the history", async (_n, chunk, expected) => {
  const seen: ChatTurn[][] = [];
  const run = (m: ChatTurn[]) => {
    seen.push(m);
    return (async function* (): AsyncIterable<SseChunk> {
      if (seen.length === 1) yield chunk;
      yield { type: "delta", text: `answer${seen.length}` };
      yield { type: "done" };
    })();
  };
  const onApproveProposal = vi.fn(async () => {});
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("assign");
  await screen.findByText("answer1");
  expect(onApproveProposal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(t("preview.approve")));
  await screen.findByText(expected);
  ask("thanks");
  await screen.findByText("answer2");
  expect(seen[1]![2]).toEqual({ role: "assistant", content: expected, trace: true });
});

test("assigned to: onApproveProposal gets uniqueName (never displayName) as the value", async () => {
  const onApproveProposal = vi.fn(async () => {});
  async function* run(): AsyncIterable<SseChunk> {
    yield assignChunk("asa@contoso.com", "Asa Oberg");
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("assign");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  await waitFor(() =>
    expect(onApproveProposal).toHaveBeenCalledWith(expect.objectContaining({ workItemId: 7, field: "System.AssignedTo", newValue: "asa@contoso.com" })),
  );
});

test("assigned to: a displayName that isn't text or is over 200 characters gives no card", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield assignChunk("a@x", 5);
    yield assignChunk("a@x", "D".repeat(201));
    yield assignChunk("x".repeat(257), "Anna");
    yield assignChunk("a@x", "D".repeat(200));
    yield { type: "delta", text: "finished" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  await screen.findByText("finished");
  expect(screen.getAllByText(t("preview.approve"))).toHaveLength(1);
});

// ---- iteration/area, move and links ----

/** A run that gives `first` in the first utterance and saves each history. */
function scripted(first: SseChunk[]) {
  const seen: ChatTurn[][] = [];
  const run = (m: ChatTurn[]) => {
    seen.push(m);
    return (async function* (): AsyncIterable<SseChunk> {
      if (seen.length === 1) yield* first;
      yield { type: "delta", text: `answer${seen.length}` };
      yield { type: "done" };
    })();
  };
  return { seen, run };
}

test("iteration proposal: card, write only on Apply, and the trace turn 'Changed Iteration on #5 to …'", async () => {
  const { seen, run } = scripted([
    { type: "proposal", proposal: { workItemId: 5, field: "System.IterationPath", newValue: "P\\Sprint 6" } },
  ]);
  const onApproveProposal = vi.fn(async () => {});
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("move");
  await screen.findByText("answer1");
  expect(onApproveProposal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(t("preview.approve")));
  await waitFor(() =>
    expect(onApproveProposal).toHaveBeenCalledWith({ workItemId: 5, field: "System.IterationPath", newValue: "P\\Sprint 6" }),
  );
  await screen.findByText("Changed Iteration on #5 to P\\Sprint 6.");
  ask("thanks");
  await screen.findByText("answer2");
  expect(seen[1]![2]).toEqual({ role: "assistant", content: "Changed Iteration on #5 to P\\Sprint 6.", trace: true });
});

test("iteration proposal: the known path becomes a link in the card", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "paths", paths: [{ kind: "iteration", path: "P\\Sprint 6" }] };
    yield { type: "proposal", proposal: { workItemId: 5, field: "System.IterationPath", newValue: "P\\Sprint 6" } };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} pathUrl={urlForPath} />);
  ask("move");
  await screen.findByText(t("preview.approve"));
  const link = container.querySelector(".proposal-change strong a");
  expect(link?.getAttribute("href")).toBe(urlForPath({ kind: "iteration", path: "P\\Sprint 6" }));
});

const MOVE_CHUNK: SseChunk = {
  type: "move-proposal",
  moveProposal: {
    field: "System.AreaPath",
    value: "P\\Web",
    items: [
      { id: 10, title: "Root", type: "User Story", current: "P" },
      { id: 11, title: "Child A", type: "Task", current: "P" },
      { id: 12, title: "Child B", type: "Task", current: "P" },
    ],
  },
};

test("move card: only checked items are written, one at a time, and the trace turn 'Moved N work items to …' follows", async () => {
  const { seen, run } = scripted([MOVE_CHUNK]);
  const active: number[] = [];
  const onApproveProposal = vi.fn(async (p: { workItemId: number }) => {
    active.push(p.workItemId);
    expect(active).toHaveLength(1); // never two at once
    await Promise.resolve();
    active.pop();
  });
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("move with children");
  await screen.findByText("answer1");
  // The rows' checkboxes (the table's header has "Select all changes").
  const boxes = ((await screen.findAllByRole("checkbox")) as HTMLInputElement[]).filter((b) => b.closest("tbody"));
  expect(boxes.map((b) => b.checked)).toEqual([true, true, true]);
  fireEvent.click(boxes[1]!);
  expect(onApproveProposal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(t("preview.approve")));
  await screen.findByText("Moved 2 work items to P\\Web.");
  expect(onApproveProposal.mock.calls.map((c) => c[0])).toEqual([
    { workItemId: 10, field: "System.AreaPath", newValue: "P\\Web" },
    { workItemId: 12, field: "System.AreaPath", newValue: "P\\Web" },
  ]);
  ask("thanks");
  await screen.findByText("answer2");
  expect(seen[1]![2]).toEqual({ role: "assistant", content: "Moved 2 work items to P\\Web.", trace: true });
});

test("move card: partly failed → '(M failed)'; all failed → no trace turn", async () => {
  const one = scripted([MOVE_CHUNK]);
  const failing = vi.fn(async (p: { workItemId: number }) => {
    if (p.workItemId === 11) throw new Error("Area: invalid");
  });
  const r1 = render(<ChatPanel store={chatStore} run={one.run} onApproveProposal={failing} />);
  ask("move");
  await screen.findByText("answer1");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  await screen.findByText("Moved 2 work items to P\\Web (1 failed).");
  expect(screen.getByText(fill(tc("chat.changeFailed"), { error: "Area: invalid" }))).toBeTruthy();
  r1.unmount();

  const two = scripted([MOVE_CHUNK]);
  const allFail = vi.fn(async () => {
    throw new Error("no");
  });
  const { container } = render(<ChatPanel store={chatStore} run={two.run} onApproveProposal={allFail} />);
  ask("move");
  await screen.findByText("answer1");
  fireEvent.click(screen.getByText(t("preview.approve")));
  await waitFor(() => expect(allFail).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(screen.queryByText(t("chat.applying"))).toBeNull());
  expect(container.textContent).not.toMatch(/Moved/);
});

test("move card: one work item gives 'Moved 1 work item to …'", async () => {
  const { run } = scripted([
    { type: "move-proposal", moveProposal: { ...MOVE_CHUNK.moveProposal!, items: [MOVE_CHUNK.moveProposal!.items[0]!] } },
  ]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn(async () => {})} />);
  ask("move");
  await screen.findByText("answer1");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  await screen.findByText("Moved 1 work item to P\\Web.");
});

test("a move card that is running survives the next send and New conversation is disabled", async () => {
  let release!: () => void;
  const { run } = scripted([MOVE_CHUNK]);
  const onApproveProposal = vi.fn(() => new Promise<void>((r) => (release = r)));
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("move");
  await screen.findByText("answer1");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  await waitFor(() => expect(onApproveProposal).toHaveBeenCalledTimes(1));
  ask("meanwhile");
  await screen.findByText("answer2");
  expect(screen.getAllByRole("checkbox").filter((b) => b.closest("tbody"))).toHaveLength(3);
  expect(screen.getByText(t("chat.newConversation")).closest("button")!.hasAttribute("disabled")).toBe(true);
  release();
  await waitFor(() => expect(onApproveProposal).toHaveBeenCalledTimes(2));
  release();
  await waitFor(() => expect(onApproveProposal).toHaveBeenCalledTimes(3));
  release();
  await screen.findByText("Moved 3 work items to P\\Web.");
});

test("invalid move-proposal chunks give no card", async () => {
  const items = Array.from({ length: 26 }, (_, i) => ({ id: i + 1, title: "T", type: "Task", current: "P" }));
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "move-proposal", moveProposal: { field: "System.AreaPath", value: "P", items } };
    yield { type: "move-proposal", moveProposal: { field: "System.State", value: "Active", items: items.slice(0, 2) } };
    yield { type: "move-proposal" } as SseChunk;
    yield { type: "delta", text: "finished" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  await screen.findByText("finished");
  expect(screen.queryByText(t("preview.approve"))).toBeNull();
});

test.each([
  [{ sourceId: 2, targetId: 7, type: "child", action: "add" }, "Linked #7 as child of #2."],
  [{ sourceId: 7, targetId: 2, type: "parent", action: "add" }, "Linked #7 as child of #2."],
  [{ sourceId: 3, targetId: 4, type: "related", action: "add" }, "Linked #3 as related to #4."],
  [{ sourceId: 2, targetId: 7, type: "child", action: "remove" }, "Removed the link between #2 and #7."],
] as const)("link card %o: write only on Apply, and a trace turn", async (link, expected) => {
  const { seen, run } = scripted([{ type: "link-proposal", linkProposal: link }]);
  const onApplyLink = vi.fn(async () => {});
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onApplyLink={onApplyLink} />);
  ask("link");
  await screen.findByText("answer1");
  expect(onApplyLink).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText(t("preview.approve")));
  await screen.findByText(expected);
  expect(onApplyLink).toHaveBeenCalledWith(link);
  ask("thanks");
  await screen.findByText("answer2");
  expect(seen[1]![2]).toEqual({ role: "assistant", content: expected, trace: true });
});

test("link card: without onApplyLink, or with an invalid proposal, no card", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "link-proposal", linkProposal: { sourceId: 2, targetId: 7, type: "child", action: "add" } };
    yield { type: "delta", text: "finished" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("link");
  await screen.findByText("finished");
  expect(screen.queryByText(t("preview.approve"))).toBeNull();

  async function* bad(): AsyncIterable<SseChunk> {
    yield { type: "link-proposal", linkProposal: { sourceId: 2, targetId: 2, type: "child", action: "add" } };
    yield { type: "delta", text: "finished2" };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={bad} onApproveProposal={vi.fn()} onApplyLink={vi.fn()} />);
  fireEvent.input(screen.getAllByPlaceholderText(t("chat.placeholder"))[1]!, { target: { value: "x" } });
  fireEvent.click(screen.getAllByText(t("chat.send"))[1]!);
  await screen.findByText("finished2");
  expect(screen.queryByText(t("preview.approve"))).toBeNull();
});

// --- traces for "may have been created" ---

import { MaybeCreatedError } from "../chat-local/local-writes";

test("a create that may have gone through adds a trace turn with the title to the history sent to the engine", async () => {
  const seen: ChatTurn[][] = [];
  let turn = 0;
  const run = (m: ChatTurn[]) => {
    seen.push(m);
    turn++;
    const n = turn;
    return (async function* (): AsyncIterable<SseChunk> {
      if (n === 1) yield createProposalChunk;
      yield { type: "delta", text: `answer${n}` };
      yield { type: "done" };
    })();
  };
  const onCreateWorkItem = vi.fn(async () => {
    throw new MaybeCreatedError(t("chat.createMaybeCreated"));
  });
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} />);
  ask("create");
  await screen.findByText("answer1");
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  const trace = "Creating \"Secret new task\" may have gone through — check in Azure DevOps before you try again.";
  await screen.findByText(trace);
  ask("create it again");
  await screen.findByText("answer2");
  expect(seen[1]).toEqual([
    { role: "user", content: "create" },
    { role: "assistant", content: "answer1" },
    { role: "assistant", content: trace, trace: true },
    { role: "user", content: "create it again" },
  ]);
});

test("an ordinary create error adds no trace turn", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield createProposalChunk;
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  const onCreateWorkItem = vi.fn(async () => {
    throw new Error("you don't have permission");
  });
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} />);
  ask("create");
  await screen.findByText("answer");
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await screen.findByText("you don't have permission");
  expect(screen.queryByText(/may have gone through/)).toBeNull();
});


// --- Final review K6: Stop marks the turns as interrupted ---

test("Stop after the first delta: the response turn is sent as interrupted, the question isn't", async () => {
  const g = gated();
  const calls: ChatTurn[][] = [];
  const run = (m: ChatTurn[], s: AbortSignal) => {
    calls.push(m);
    return g.run(m, s);
  };
  let clock = 0;
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} now={() => clock} />);
  ask("hi");
  g.push({ type: "delta", text: "half" });
  await screen.findByText("half");
  clock += 1000;
  fireEvent.click(screen.getByText(t("chat.stop")));
  await waitFor(() => expect(screen.getByText(t("chat.send"))).toBeTruthy());
  // The stop note shows once (no extra "Response interrupted." under the bubble).
  expect(screen.getByText(t("chat.stopped"))).toBeTruthy();
  expect(screen.queryByText(t("chat.interrupted"))).toBeNull();
  ask("again");
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]).toEqual([
    { role: "user", content: "hi" },
    { role: "assistant", content: "half", interrupted: true },
    { role: "user", content: "again" },
  ]);
});

test("Stop before the first delta: the question without a response is sent as interrupted", async () => {
  const g = gated();
  const calls: ChatTurn[][] = [];
  const run = (m: ChatTurn[], s: AbortSignal) => {
    calls.push(m);
    return g.run(m, s);
  };
  let clock = 0;
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} now={() => clock} />);
  ask("hi");
  await screen.findByTestId("chat-typing");
  clock += 1000;
  fireEvent.click(screen.getByText(t("chat.stop")));
  await waitFor(() => expect(screen.getByText(t("chat.send"))).toBeTruthy());
  ask("new question");
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]).toEqual([
    { role: "user", content: "hi", interrupted: true },
    { role: "user", content: "new question" },
  ]);
});

test("Enter while a response streams: the old response is marked interrupted, as with Stop", async () => {
  const g = gated();
  const calls: ChatTurn[][] = [];
  const run = (m: ChatTurn[], s: AbortSignal) => {
    calls.push(m);
    return g.run(m, s);
  };
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  g.push({ type: "delta", text: "half" });
  await screen.findByText("half");
  const box = screen.getByPlaceholderText(t("chat.placeholder"));
  fireEvent.input(box, { target: { value: "one more" } });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]).toEqual([
    { role: "user", content: "hi" },
    { role: "assistant", content: "half", interrupted: true },
    { role: "user", content: "one more" },
  ]);
  expect(screen.getByText(t("chat.interrupted"))).toBeTruthy();
});

test("Stop: the interrupted turn is saved as interrupted", async () => {
  const g = gated();
  let clock = 0;
  render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} projectId="p1" now={() => clock} />);
  ask("hi");
  g.push({ type: "delta", text: "in part" });
  await screen.findByText("in part");
  clock += 1000;
  fireEvent.click(screen.getByText(t("chat.stop")));
  await waitFor(() => expect(stored("p1")).toContain('"interrupted":true'));
});

// --- Final review K3/K4 in the chat ---

test("the revision from the card's read goes along with the approval (K3)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.State", newValue: "Closed" } };
    yield { type: "done" };
  }
  const onApproveProposal = vi.fn(async () => {});
  const { container } = render(
    <ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} onReadCurrent={async () => ({ value: "Active", rev: 11 })} />,
  );
  await submit("close");
  await waitFor(() => expect(container.querySelector(".proposal-change del")?.textContent).toBe("Active"));
  fireEvent.click(screen.getByText(t("preview.approve")));
  await waitFor(() =>
    expect(onApproveProposal).toHaveBeenCalledWith({ workItemId: 7, field: "System.State", newValue: "Closed", rev: 11 }),
  );
});

test("an uncertain append (network error): 'may have been saved', Apply doesn't come back, a trace turn is added (K4)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "field-append", proposal: { workItemId: 7, field: "System.Description", addition: "line" } };
    yield { type: "done" };
  }
  const calls: ChatTurn[][] = [];
  const runAll = (m: ChatTurn[]) => {
    calls.push(m);
    return run();
  };
  const onApproveProposal = vi.fn(async () => {
    throw Object.assign(new Error(t("chat.maybeSaved")), { uncertain: true });
  });
  render(<ChatPanel store={chatStore} run={runAll} onApproveProposal={onApproveProposal} />);
  await submit("append");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  expect(await screen.findByText(t("chat.maybeSaved"))).toBeTruthy();
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(t("preview.approve"))).toBeNull();
  expect(onApproveProposal).toHaveBeenCalledOnce();
  const trace = "The change to the description on #7 may have gone through — check in Azure DevOps before you try again.";
  expect(screen.getByText(trace)).toBeTruthy();
  await submit("next");
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]).toContainEqual({ role: "assistant", content: trace, trace: true });
});

test("Discard while the approval's read is in progress (Replace in a rich field) never writes", async () => {
  const onApproveProposal = vi.fn(async () => {});
  let release!: (v: { value: string; rev: number }) => void;
  const onReadCurrent = vi.fn(() => new Promise<{ value: string; rev: number }>((r) => (release = r)));
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new" } };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} onReadCurrent={onReadCurrent} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText(isCardTitle);
  fireEvent.click(screen.getByText(t("preview.approve")));
  expect(onReadCurrent).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText(t("chat.reject")));
  await screen.findByText(t("chat.proposalRejected"));
  release({ value: "<p>simple</p>", rev: 5 });
  await new Promise((r) => setTimeout(r, 50));
  expect(onApproveProposal).not.toHaveBeenCalled();
  expect(screen.getByText(t("chat.proposalRejected"))).toBeTruthy();
});

test("an approved title change: the chips show the new title and the trace turn carries it", async () => {
  let captured: ChatTurn[] | undefined;
  let round = 0;
  async function* run(messages: ChatTurn[]): AsyncIterable<SseChunk> {
    round++;
    captured = messages;
    if (round === 1) {
      yield { type: "refs", refs: [{ id: 7, title: "Old title", type: "Task", state: "New" }] };
      yield { type: "delta", text: "Suggestion for #7" };
      yield { type: "proposal", proposal: { workItemId: 7, field: "System.Title", newValue: "New title" } };
    } else {
      yield { type: "delta", text: "Done with #7" };
    }
    yield { type: "done" };
  }
  const onApproveProposal = vi.fn(async () => ({ id: 7, title: "New title", type: "Task", state: "New" }));
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} workItemUrl={urlFor} />);
  await submit();
  await screen.findByText("Old title");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  await waitFor(() => expect(screen.queryByText("Old title")).toBeNull());
  expect(screen.getAllByText("New title").length).toBeGreaterThan(0);
  await submit("and then?");
  await waitFor(() => expect(round).toBe(2));
  expect(captured?.some((m) => m.role === "assistant" && m.content === 'Changed Title on #7 to New title.')).toBe(true);
});

test("the chat follows down when a card grows on its own (read after showing)", async () => {
  let release!: (v: { value: string; rev: number }) => void;
  const onReadCurrent = vi.fn(() => new Promise<{ value: string; rev: number }>((r) => (release = r)));
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.State", newValue: "Closed" } };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onReadCurrent={onReadCurrent} />);
  const log = container.querySelector(".chat-log") as HTMLElement;
  // jsdom has no layout: height and scroll position are controlled here.
  let height = 500;
  let top = 0;
  Object.defineProperty(log, "scrollHeight", { configurable: true, get: () => height });
  Object.defineProperty(log, "scrollTop", { configurable: true, get: () => top, set: (v: number) => (top = v) });
  await submit();
  await screen.findByText(isCardTitle);
  await waitFor(() => expect(top).toBe(500));
  // The card's current value arrives afterwards and makes the card taller — no new state in the panel.
  height = 900;
  release({ value: "Active", rev: 3 });
  await screen.findByText("Active");
  // Right when the row is there, not only at the panel's next rerender.
  expect(top).toBe(900);
});

test("someone who scrolled up isn't yanked down when a card grows", async () => {
  let release!: (v: { value: string; rev: number }) => void;
  const onReadCurrent = vi.fn(() => new Promise<{ value: string; rev: number }>((r) => (release = r)));
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.State", newValue: "Closed" } };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onReadCurrent={onReadCurrent} />);
  const log = container.querySelector(".chat-log") as HTMLElement;
  let height = 500;
  let top = 0;
  Object.defineProperty(log, "scrollHeight", { configurable: true, get: () => height });
  Object.defineProperty(log, "scrollTop", { configurable: true, get: () => top, set: (v: number) => (top = v) });
  await submit();
  await screen.findByText(isCardTitle);
  await waitFor(() => expect(top).toBe(500));
  top = 100; // the user is reading older messages
  fireEvent.scroll(log);
  height = 900;
  release({ value: "Active", rev: 3 });
  await screen.findByText("Active");
  await new Promise((r) => setTimeout(r, 30));
  expect(top).toBe(100);
});

// ---- source chips and the Sources row ----

const SRC_ORG = "https://dev.azure.com/org";
const learnSource = { key: "s0000000a", kind: "msdocs" as const, title: "About sprints", url: "https://learn.microsoft.com/en-us/azure/devops/x" };
const wikiSource = { key: "s0000000b", kind: "wiki" as const, title: "Release routine", url: `${SRC_ORG}/p/_wiki/wikis/W/1/R` };

function sourcesRun(text: string): () => AsyncIterable<SseChunk> {
  return async function* () {
    yield { type: "sources", sources: [learnSource, wikiSource] };
    yield { type: "delta", text };
    yield { type: "done" };
  };
}

test("the sources chunk turns known [source:<key>] into numbered chips, shows the origin at the top and the cards last in the response", async () => {
  const text = `Sprints [source:${learnSource.key}]. The routine [Source: ${wikiSource.key}]. Again [source:${learnSource.key}]. Unknown [source:s99999999].`;
  render(<ChatPanel store={chatStore} run={sourcesRun(text)} onApproveProposal={vi.fn()} orgUrl={SRC_ORG} />);
  ask("hi");
  const bubble = await waitFor(() => {
    const b = document.querySelector(".bubble-md");
    expect(b?.querySelector(".src-row") ?? null).not.toBeNull();
    return b!;
  });
  await waitFor(() => expect(bubble.querySelectorAll("a.src-num")).toHaveLength(3));
  const nums = Array.from(bubble.querySelectorAll<HTMLAnchorElement>("a.src-num"));
  expect(nums.map((a) => a.textContent)).toEqual(["1", "2", "1"]);
  expect(nums[0]!.href).toBe(learnSource.url);
  expect(nums[0]!.target).toBe("_blank");
  expect(nums[0]!.rel).toBe("noopener noreferrer");
  expect(nums[1]!.getAttribute("aria-label")).toBe("Source 2: Release routine");
  // An unknown marker is hidden.
  expect(bubble.textContent).not.toContain("[source:");
  expect(bubble.querySelector(".src-origin")?.textContent).toBe("From the project wiki and the Azure DevOps documentation");
  // The origin line is first in the bubble, the cards last.
  expect(bubble.firstElementChild?.className).toBe("src-origin");
  const row = bubble.querySelector(".src-row")!;
  expect(bubble.lastElementChild).toBe(row);
  expect(Array.from(row.querySelectorAll(".src-chip-title")).map((e) => e.textContent)).toEqual(["About sprints", "Release routine"]);
});

test("without orgUrl the wiki source becomes a number without a link but the Microsoft Learn source a link", async () => {
  render(<ChatPanel store={chatStore} run={sourcesRun(`A [source:${learnSource.key}] B [source:${wikiSource.key}]`)} onApproveProposal={vi.fn()} />);
  ask("hi");
  const bubble = await waitFor(() => {
    const b = document.querySelector(".bubble-md");
    expect(b?.querySelector("a.src-num") ?? null).not.toBeNull();
    expect(b?.querySelector(".src-row") ?? null).not.toBeNull();
    return b!;
  });
  // The number chip and the card for the Learn source are links; the wiki source is text.
  expect(Array.from(bubble.querySelectorAll("a")).map((a) => a.getAttribute("href"))).toEqual([learnSource.url, learnSource.url]);
  expect(bubble.querySelector("span.src-num")?.textContent).toBe("2");
  expect(bubble.textContent).toContain("Release routine");
});

test("sources survive a reload (sessionStorage) and are cleared on New conversation", async () => {
  const text = `See [source:${learnSource.key}]`;
  const first = render(<ChatPanel store={chatStore} run={sourcesRun(text)} onApproveProposal={vi.fn()} projectId="ps" saveDelayMs={0} orgUrl={SRC_ORG} />);
  ask("hi");
  await waitFor(() => expect(document.querySelector("a.src-num")).not.toBeNull());
  await waitFor(() => expect(stored("ps")).toContain(learnSource.url));
  first.unmount();

  // After the reload the engine responds without a sources chunk: the map should be empty.
  async function* bare(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: `Again [source:${learnSource.key}]` };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={bare} onApproveProposal={vi.fn()} projectId="ps" saveDelayMs={0} orgUrl={SRC_ORG} />);
  await waitFor(() => expect(document.querySelector(".bubble-md a.src-num")?.getAttribute("href")).toBe(learnSource.url));
  expect(document.querySelector(".src-row")).not.toBeNull();

  fireEvent.click(screen.getByText(t("chat.newConversation")));
  expect(stored("ps")).toBeNull();
  ask("again");
  // Without known sources the marker is hidden.
  await screen.findByText("Again");
  expect(document.querySelector(".src-num, .src-row, .src-origin")).toBeNull();
});

test("invalid entries in the sources chunk are ignored", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield {
      type: "sources",
      sources: [{ key: "s0000000a", kind: "web", title: "X", url: "https://learn.microsoft.com/x" } as never, null as never, wikiSource],
    };
    yield { type: "delta", text: `A [source:s0000000a] B [source:${wikiSource.key}]` };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} orgUrl={SRC_ORG} />);
  ask("hi");
  await waitFor(() => expect(document.querySelector(".bubble-md a.src-num")).not.toBeNull());
  expect(document.querySelectorAll(".bubble-md a.src-num")).toHaveLength(1);
  expect(document.querySelector(".bubble-md a.src-num")?.textContent).toBe("1");
  expect(document.querySelector(".bubble-md")!.textContent).not.toContain("[source:s0000000a]");
});

test("run gets the most recently mentioned known work items (recentRefs), newest first", async () => {
  const extras: unknown[] = [];
  let call = 0;
  async function* run(_m: ChatTurn[], _s: AbortSignal, extra?: unknown): AsyncIterable<SseChunk> {
    extras.push(extra);
    if (call++ === 0) {
      yield { type: "refs", refs: [{ id: 4, title: "Sign-in", type: "User Story", state: "New" }, { id: 7, title: "Button", type: "Task", state: "Active" }] };
      yield { type: "delta", text: "Found #7 and #4." };
    }
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  const box = screen.getByPlaceholderText(t("chat.placeholder"));
  fireEvent.input(box, { target: { value: "search sign-in" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(extras).toHaveLength(1));
  expect(extras[0]).toEqual({ recentRefs: [] });
  await screen.findByText(/Found/);
  fireEvent.input(box, { target: { value: "create a task under it" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(extras).toHaveLength(2));
  expect(extras[1]).toEqual({
    recentRefs: [
      { id: 4, title: "Sign-in", type: "User Story" },
      { id: 7, title: "Button", type: "Task" },
    ],
  });
});

// --- Field mapping: custom fields ---

import { t as tCustom } from "../i18n/en-custom";

const CUSTOM_CHUNK: SseChunk = {
  type: "field-proposal-v2",
  customFieldProposal: {
    workItemId: 4,
    field: "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d",
    fieldName: "Requirement level",
    kind: "pick",
    newValue: "Should",
    mode: "replace",
    allowed: ["Must", "Should"],
  },
};

test("field-proposal-v2: the card writes only on Apply and the trace turn goes with the next question", async () => {
  const { seen, run } = scripted([CUSTOM_CHUNK]);
  const onApplyCustomField = vi.fn(async () => null);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onApplyCustomField={onApplyCustomField} />);
  await submit("set the requirement level on #4 to should");
  const approve = await screen.findByRole("button", { name: tCustom("custom.approve") });
  expect(onApplyCustomField).not.toHaveBeenCalled();
  fireEvent.click(approve);
  // Phase D: the card stays in its original look with the status line.
  await screen.findByText(new RegExp(`^${tCards("card.applied")}`));
  expect(onApplyCustomField).toHaveBeenCalledWith(expect.objectContaining({ field: CUSTOM_CHUNK.customFieldProposal!.field, newValue: "Should" }));
  await submit("thanks");
  await waitFor(() => expect(seen).toHaveLength(2));
  expect(seen[1].some((m) => m.role === "assistant" && m.content === "Changed the field Requirement level on #4 to Should.")).toBe(true);
});

test("field-proposal-v2 without onApplyCustomField gives no card", async () => {
  const { run } = scripted([CUSTOM_CHUNK]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  await submit("x");
  await screen.findByText("answer1");
  expect(screen.queryByRole("button", { name: tCustom("custom.approve") })).toBeNull();
});

// --- Plans in the chat ---

import { fill as fillPlan, t as tPlan } from "../i18n/en-plan";
import type { PlanProposal } from "@boardmate/shared/src/plan";

const CHAT_PLAN: PlanProposal = {
  summary: "Export",
  rows: 0,
  steps: [
    { kind: "create", proposal: { type: "User Story", title: "Export" } },
    { kind: "create", proposal: { type: "Task", title: "API" }, parent: "(1)" },
  ],
};

function creator() {
  let id = 500;
  return vi.fn(async (p: CreateProposal) => ({ id: id++, title: p.title, type: p.type, state: "New" }));
}

test("plan-proposal: the card shows, runs only on click, and the trace turn goes with the next question", async () => {
  const { seen, run } = scripted([{ type: "plan-proposal", planProposal: CHAT_PLAN }]);
  const onCreateWorkItem = creator();
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} />);
  await submit("create export with a task");
  const runBtn = await screen.findByRole("button", { name: tPlan("plan.run") });
  expect(onCreateWorkItem).not.toHaveBeenCalled();
  fireEvent.click(runBtn);
  await screen.findByText(fillPlan(tPlan("plan.summary"), { done: 2, failed: 0, skipped: 0 }));
  expect(onCreateWorkItem.mock.calls.map(([p]) => p.parentId)).toEqual([undefined, 500]);
  await submit("thanks");
  await waitFor(() => expect(seen).toHaveLength(2));
  expect(seen[1].some((m) => m.role === "assistant" && m.content === "The plan ran: 2 done, 0 failed, 0 skipped. Created #500, #501.")).toBe(true);
});

test("plan-proposal without onCreateWorkItem or with an invalid plan gives no card", async () => {
  const bad = { ...CHAT_PLAN, steps: [{ kind: "create", proposal: { type: "Task", title: "A" }, parent: "(2)" }] };
  for (const [chunk, withCreate] of [
    [{ type: "plan-proposal", planProposal: CHAT_PLAN }, false],
    [{ type: "plan-proposal", planProposal: bad }, true],
  ] as const) {
    const { run } = scripted([chunk as SseChunk]);
    const { unmount } = render(
      <ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} {...(withCreate ? { onCreateWorkItem: creator() } : {})} />,
    );
    await submit("x");
    await screen.findByText("answer1");
    expect(screen.queryByRole("heading", { name: "Export" })).toBeNull();
    unmount();
  }
});

test("a running plan is saved continuously, and after a reload the card is read-only with a trace turn", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let id = 700;
  const onCreateWorkItem = vi.fn(async (p: CreateProposal) => {
    if (p.title === "API") await gate;
    return { id: id++, title: p.title, type: p.type, state: "New" };
  });
  const { run } = scripted([{ type: "plan-proposal", planProposal: CHAT_PLAN }]);
  const first = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} projectId="pp" saveDelayMs={0} />);
  await submit("plan");
  fireEvent.click(await screen.findByRole("button", { name: tPlan("plan.run") }));
  await waitFor(() => expect(stored("pp")).toContain('"createdId":700'));
  window.dispatchEvent(new Event("pagehide"));
  first.unmount();
  release();

  render(<ChatPanel store={chatStore} run={noRun} onApproveProposal={vi.fn()} onCreateWorkItem={onCreateWorkItem} projectId="pp" saveDelayMs={0} />);
  // "API" was running when the page unloaded: may have been created, and isn't rerun.
  expect(await screen.findByText(tPlan("plan.status.maybe-created"))).toBeTruthy();
  expect(screen.queryByRole("button", { name: tPlan("plan.runRemaining") })).toBeNull();
  // #700 becomes a chip in the trace turn, so the text is split into several elements.
  expect(screen.getByText(/^The plan was interrupted when the page reloaded: 1 done, 1 failed, 0 skipped\. Created/)).toBeTruthy();
  // The trace turn is written once: the state is saved as already interrupted.
  await waitFor(() => expect(stored("pp")).toMatch(/"phase":"running","interrupted":true/));
  expect(onCreateWorkItem).toHaveBeenCalledTimes(2); // no automatic continuation
});

// --- Work item cards: the item chunk ---

test("an item chunk is added to the map and saved with the chat; a card without a valid ID is dropped", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "item", item: { id: 12, title: "Export", type: "Task", state: "New", tags: [], missing: [] } } as SseChunk;
    yield { type: "item", item: { id: "x" } } as unknown as SseChunk;
    yield { type: "delta", text: "[item:12]\nMissing AC." };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" saveDelayMs={0} />);
  ask("what do you know about 12?");
  await waitFor(() => expect(stored("p1")).toContain('"items"'));
  const saved = JSON.parse(stored("p1")!) as { items: { id: unknown }[] };
  expect(saved.items.map((i) => i.id)).toEqual([12]);
});

test("the assistant's [item:id] becomes a work item card; the second card is collapsed; without card data a chip", async () => {
  const item = (id: number) => ({ id, title: `Work item ${id}`, type: "Task", state: "New", tags: [], missing: [] });
  const runs: ChatTurn[][] = [];
  let turn = 0;
  const run = (m: ChatTurn[]) => {
    runs.push(m);
    const n = ++turn;
    return (async function* (): AsyncIterable<SseChunk> {
      if (n === 1) {
        yield { type: "refs", refs: [{ id: 30, title: "Without card", type: "Task", state: "New" }] };
        yield { type: "item", item: item(12) } as SseChunk;
        yield { type: "item", item: item(13) } as SseChunk;
        yield { type: "delta", text: "[item:12]\nMissing AC.\n\n[item:13]\n\n[item:30]" };
      } else yield { type: "delta", text: "ok" };
      yield { type: "done" };
    })();
  };
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("tell me");
  await waitFor(() => expect(container.querySelectorAll(".item-card")).toHaveLength(2));
  const [first, second] = [...container.querySelectorAll(".item-card")] as HTMLElement[];
  expect(first.querySelector(".item-grid, .item-actions")).not.toBeNull();
  expect(second.querySelector(".item-actions")).toBeNull();
  expect(container.querySelector(".bubble-md")?.textContent).not.toContain("[item:");
  // The quick button sends an ordinary question.
  fireEvent.click(within(first).getByRole("button", { name: "Break down work item" }));
  await waitFor(() => expect(runs).toHaveLength(2));
  expect(runs[1]!.at(-1)).toMatchObject({ role: "user", content: "Break down #12" });
});

test("a field list the model writes after the work item card isn't shown (the card shows the fields)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "item", item: { id: 3, title: "Filter", type: "User Story", state: "New", tags: [], missing: [] } } as SseChunk;
    yield { type: "delta", text: "[item:3]\n\n**Title:** Filter\n**Type:** User Story\n**State:** New\n\nReady for the sprint." };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("what do you know about 3?");
  await waitFor(() => expect(container.querySelector(".item-card")).not.toBeNull());
  const bubble = container.querySelector(".bubble-md")!;
  expect(bubble.textContent).toContain("Ready for the sprint.");
  // The hiding is loaded lazily together with the card.
  await waitFor(() => expect(bubble.textContent).not.toContain("Type:"));
});

test("the header: the context badge only with project context; the model and New conversation are in the header", () => {
  const { container, unmount } = render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} hasProjectContext initialModel="openai/gpt-4o-mini" />);
  const header = container.querySelector("header.chat-toolbar") as HTMLElement;
  expect(header).toBeTruthy();
  expect(container.querySelector(".chat-panel")).toBeTruthy();
  within(header).getByRole("button", { name: t("chat.contextActive") });
  within(header).getByTestId("chat-model");
  within(header).getByRole("button", { name: new RegExp(t("chat.newConversation")) });
  unmount();
  const again = render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} />);
  const plain = again.container.querySelector("header.chat-toolbar") as HTMLElement;
  expect(within(plain).queryByRole("button", { name: t("chat.contextActive") })).toBeNull();
});

test("the starter cards: four, without type names (process agnostic)", () => {
  const { container } = render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} />);
  const cards = [...container.querySelectorAll(".starter-card")];
  expect(cards).toHaveLength(4);
  const text = cards.map((g) => g.textContent ?? "").join(" ").toLowerCase();
  for (const typ of ["bug", "task", "user story", "epic", "feature", "issue", "product backlog"]) {
    expect(text).not.toContain(typ);
  }
});

test("Break down a work item: fills the input with # and waits — nothing is sent", () => {
  const run = vi.fn();
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${t("chat.starterBreakdown")}`) }));
  const box = screen.getByPlaceholderText(t("chat.placeholder")) as HTMLTextAreaElement;
  expect(box.value).toBe(t("chat.starterBreakdownText"));
  expect(document.activeElement).toBe(box);
  expect(box.selectionStart).toBe(box.value.length);
  expect(run).not.toHaveBeenCalled();
});

test("Break down a work item: with a work item in the conversation the # list opens right away", async () => {
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} suggestWorkItems={async () => [{ id: 42, title: "Export", type: "Feature", state: "Active" }]} />);
  typeInto("#ex");
  fireEvent.click(await screen.findByRole("option", { name: /#42/ }));
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${t("chat.starterBreakdown")}`) }));
  await screen.findByRole("option", { name: /#42 Export/ });
});

// --- Reply suggestions ---
const suggestionGroup = () => screen.queryByRole("group", { name: t("chat.replySuggestions") });

test("reply suggestions: buttons under the latest response; a click sends the suggestion as an ordinary question; hidden while sending", async () => {
  const seen: ChatTurn[][] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const run = (messages: ChatTurn[]) => {
    seen.push(messages);
    const n = seen.length;
    return (async function* (): AsyncIterable<SseChunk> {
      if (n === 1) {
        yield { type: "delta", text: "Three are blocked." };
        yield { type: "reply-suggestions", replySuggestions: ["Show the blocked ones", "Who owns them?"] };
      } else {
        await gate;
        yield { type: "delta", text: "Here they are." };
      }
      yield { type: "done" };
    })();
  };
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("how is the sprint going?");
  await screen.findByRole("button", { name: "Show the blocked ones" });
  const group = suggestionGroup()!;
  expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["Show the blocked ones", "Who owns them?"]);
  fireEvent.click(screen.getByRole("button", { name: "Who owns them?" }));
  await waitFor(() => expect(seen).toHaveLength(2));
  expect(seen[1].at(-1)).toEqual({ role: "user", content: "Who owns them?" });
  // While sending, and after a response without suggestions: no buttons.
  expect(suggestionGroup()).toBeNull();
  release();
  await screen.findByText("Here they are.");
  await waitFor(() => expect(screen.queryByTestId("chat-sending")).toBeNull());
  expect(suggestionGroup()).toBeNull();
});

test("reply suggestions: not shown while an unanswered proposal card is waiting; shown after Discard", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "A suggestion is shown." };
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new text" } };
    yield { type: "reply-suggestions", replySuggestions: ["Show #7"] };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("change the description");
  fireEvent.click(await screen.findByText(t("chat.reject")));
  await screen.findByText(t("chat.proposalRejected"));
  await screen.findByRole("button", { name: "Show #7" });
});

test("reply suggestions: hidden while a proposal card is untouched", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "A suggestion is shown." };
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new text" } };
    yield { type: "reply-suggestions", replySuggestions: ["Show #7"] };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("change the description");
  await screen.findByText(t("chat.reject"));
  await waitFor(() => expect(screen.queryByTestId("chat-sending")).toBeNull());
  expect(suggestionGroup()).toBeNull();
});

test("reply suggestions: none after an error", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Partial answer" };
    yield { type: "reply-suggestions", replySuggestions: ["Show more"] };
    yield { type: "error", message: "The AI service isn't responding" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  await screen.findByText(/The AI service isn't responding/);
  await waitFor(() => expect(screen.queryByTestId("chat-sending")).toBeNull());
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
});

test("reply suggestions: cleaned in the client (plain text, no links); none valid → no row", async () => {
  let n = 0;
  const run = () =>
    (async function* (): AsyncIterable<SseChunk> {
      n++;
      yield { type: "delta", text: `Answer ${n}` };
      yield { type: "reply-suggestions", replySuggestions: n === 1 ? ["x", "Open [link](https://evil.example)"] : ["x"] };
      yield { type: "done" };
    })();
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("one");
  await screen.findByRole("button", { name: "Open link" });
  expect(within(suggestionGroup()!).getAllByRole("button")).toHaveLength(1);
  expect(container.querySelector('a[href="https://evil.example"]')).toBeNull();
  ask("two");
  await screen.findByText("Answer 2");
  await waitFor(() => expect(screen.queryByTestId("chat-sending")).toBeNull());
  expect(suggestionGroup()).toBeNull();
});

test("reply suggestions are saved with the chat and remain after a reload; New conversation removes them", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Answer." };
    yield { type: "reply-suggestions", replySuggestions: ["Show more"] };
    yield { type: "done" };
  }
  const first = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p-sugg" saveDelayMs={0} />);
  ask("hi");
  await screen.findByRole("button", { name: "Show more" });
  await waitFor(() => expect(JSON.parse(stored("p-sugg") ?? "{}").replySuggestions).toEqual(["Show more"]));
  first.unmount();
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p-sugg" saveDelayMs={0} />);
  await screen.findByRole("button", { name: "Show more" });
  fireEvent.click(screen.getByText(t("chat.newConversation")));
  await waitFor(() => expect(suggestionGroup()).toBeNull());
});

test("the fixed follow-up questions are gone", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "#42 is about the export." };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("what is 42");
  await screen.findByText(/is about the export/);
  await waitFor(() => expect(screen.queryByTestId("chat-sending")).toBeNull());
  expect(screen.queryByRole("button", { name: /^Break down #42/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^What's missing in #42/ })).toBeNull();
});

test("reply suggestions from storage are cleaned before they're shown, and hidden while a restored card is waiting", async () => {
  const base: PersistedChat = {
    history: [
      { role: "user", content: "hi", at: 1 },
      { role: "assistant", content: "Answer.", at: 2 },
    ],
    refs: [],
    types: [],
    replySuggestions: ["Open [link](https://evil.example)"],
  };
  store("p-r1", base);
  const first = render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} projectId="p-r1" />);
  await screen.findByRole("button", { name: "Open link" });
  first.unmount();
  // Phase D: a restored card nobody decided on has expired, so it doesn't hold the suggestions back.
  store("p-r2", { ...base, cards: [{ key: 1, at: 1, chunks: [{ type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "x" } }] }] });
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} projectId="p-r2" />);
  await screen.findByText(tc("card.expired"));
  expect(screen.queryByText(t("chat.reject"))).toBeNull();
  await screen.findByRole("button", { name: "Open link" });
});

test("reply suggestions: a card the lazy check rejects (nothing is shown) doesn't hide the suggestions", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Answer." };
    yield { type: "proposal", proposal: { workItemId: 7, field: "Unknown.Field", newValue: "x" } };
    yield { type: "move-proposal", moveProposal: { field: "System.IterationPath" } as never };
    yield { type: "link-proposal", linkProposal: { sourceId: 1 } as never };
    yield { type: "create-proposal", createProposal: { title: "" } as never };
    yield { type: "node-proposal", nodeProposal: { kind: "unknown" } as never };
    yield { type: "field-proposal-v2", customFieldProposal: { workItemId: "x" } as never };
    yield { type: "plan-proposal", planProposal: { steps: "no" } as never };
    yield { type: "reply-suggestions", replySuggestions: ["Show more"] };
    yield { type: "done" };
  }
  render(
    <ChatPanel
      store={chatStore}
      run={run}
      onApproveProposal={vi.fn()}
      onCreateWorkItem={vi.fn()}
      onApplyLink={vi.fn()}
      onCreateNode={vi.fn()}
      onApplyCustomField={vi.fn()}
    />,
  );
  ask("hi");
  await screen.findByRole("button", { name: "Show more" }, { timeout: 3000 });
});

test("reply suggestions: hidden while a plan is waiting; a restored plan interrupted on reload doesn't block, but its trace line removes the old suggestions", async () => {
  const plan = CHAT_PLAN;
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "A plan is shown." };
    yield { type: "plan-proposal", planProposal: plan };
    yield { type: "reply-suggestions", replySuggestions: ["Show more"] };
    yield { type: "done" };
  }
  const first = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} />);
  ask("do two things");
  await screen.findByText("A plan is shown.");
  await waitFor(() => expect(screen.queryByTestId("chat-sending")).toBeNull());
  expect(suggestionGroup()).toBeNull();
  first.unmount();

  store("p-plan", {
    history: [
      { role: "user", content: "do two things", at: 1 },
      { role: "assistant", content: "A plan is shown.", at: 2 },
    ],
    refs: [],
    types: [],
    cards: [{ key: 1, at: 1, chunks: [{ type: "plan-proposal", planProposal: plan }], plan: { selected: ["0"], outcomes: [], phase: "running" }, touched: true }],
    replySuggestions: ["Show more"],
  });
  async function* next(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Like this." };
    yield { type: "reply-suggestions", replySuggestions: ["Show more"] };
    yield { type: "done" };
  }
  render(<ChatPanel store={chatStore} run={next} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} projectId="p-plan" />);
  // The trace line about the interrupted plan describes a new state: the suggestions from before the change aren't shown.
  expect(await screen.findByText(/^The plan was interrupted when the page reloaded/)).toBeTruthy();
  await new Promise((r) => setTimeout(r, 30));
  expect(suggestionGroup()).toBeNull();
  // The next response gives new suggestions (the plan no longer blocks).
  ask("and then?");
  await screen.findByRole("button", { name: "Show more" }, { timeout: 3000 });
});

test("reply suggestions: Stop and errors drop the suggestions, so they aren't saved", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Partial answer." };
    yield { type: "reply-suggestions", replySuggestions: ["Show more"] };
    await gate;
    yield { type: "done" };
  }
  let clock = 0;
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p-stop" saveDelayMs={0} now={() => clock} />);
  ask("hi");
  await screen.findByText("Partial answer.");
  clock += 1000; // long after sending — no double click
  fireEvent.click(screen.getByText(t("chat.stop")));
  release();
  await screen.findByTestId("chat-stopped");
  await waitFor(() => expect(stored("p-stop")).not.toBeNull());
  expect(JSON.parse(stored("p-stop")!).replySuggestions).toBeUndefined();
});

// --- # suggestions in the input ---
const EXPORT = { id: 42, title: "Data export", type: "Feature", state: "Active" };
const IMPORT = { id: 43, title: "Import", type: "Feature", state: "New" };

function typeInto(text: string) {
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: text } });
}
const inputBox = () => screen.getByPlaceholderText(t("chat.placeholder")) as HTMLTextAreaElement;

test("# suggestions: the list shows matches; arrows and Enter pick #id and don't send", async () => {
  const run = vi.fn();
  const suggest = vi.fn(async () => [EXPORT, IMPORT]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} suggestWorkItems={suggest} />);
  typeInto("Break down #ex");
  const list = await screen.findByRole("listbox", { name: t("chat.mentionList") });
  await within(list).findByRole("option", { name: /#42 Data export/ });
  expect(suggest).toHaveBeenLastCalledWith("ex");
  await waitFor(() => expect(inputBox().getAttribute("aria-activedescendant")).toBe(within(list).getAllByRole("option")[0].id));
  fireEvent.keyDown(inputBox(), { key: "ArrowDown" });
  expect(within(list).getAllByRole("option")[1].getAttribute("aria-selected")).toBe("true");
  fireEvent.keyDown(inputBox(), { key: "ArrowUp" });
  fireEvent.keyDown(inputBox(), { key: "Enter" });
  expect(inputBox().value).toBe("Break down #42 ");
  expect(run).not.toHaveBeenCalled();
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("# suggestions: a click picks; Escape only closes the list and Enter then sends", async () => {
  const run = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "done" };
  });
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} suggestWorkItems={async () => [EXPORT, IMPORT]} />);
  typeInto("#im");
  fireEvent.click(await screen.findByRole("option", { name: /#43 Import/ }));
  expect(inputBox().value).toBe("#43 ");
  typeInto("#43 and #ex");
  await screen.findByRole("listbox");
  await waitFor(() => expect(inputBox().getAttribute("aria-activedescendant")).not.toBeNull());
  fireEvent.keyDown(inputBox(), { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(inputBox().value).toBe("#43 and #ex");
  fireEvent.keyDown(inputBox(), { key: "Enter" });
  await waitFor(() => expect(run).toHaveBeenCalled());
});

test("# suggestions: an old response never overwrites a newer one", async () => {
  const pending = new Map<string, (r: (typeof EXPORT)[]) => void>();
  const suggest = vi.fn((q: string) => new Promise<(typeof EXPORT)[]>((r) => pending.set(q, r)));
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} suggestWorkItems={suggest} />);
  typeInto("#e");
  await waitFor(() => expect(suggest).toHaveBeenCalledWith("e"));
  typeInto("#ex");
  await waitFor(() => expect(suggest).toHaveBeenCalledWith("ex"));
  pending.get("ex")!([EXPORT]);
  await screen.findByRole("option", { name: /#42/ });
  pending.get("e")!([IMPORT]);
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByRole("option", { name: /#43/ })).toBeNull();
  screen.getByRole("option", { name: /#42/ });
});

test("# suggestions: # in the middle of a word opens no list and doesn't search", async () => {
  const suggest = vi.fn(async () => [EXPORT]);
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} suggestWorkItems={suggest} />);
  typeInto("abc#ex");
  await new Promise((r) => setTimeout(r, 300));
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(suggest).not.toHaveBeenCalled();
});

test("Referencing: one chip per picked #id in the text; × removes it from the text", async () => {
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} suggestWorkItems={async () => [EXPORT]} />);
  typeInto("What's missing in #ex");
  fireEvent.click(await screen.findByRole("option", { name: /#42/ }));
  const row = screen.getByRole("group", { name: t("chat.referencing") });
  within(row).getByText(/Data export/);
  fireEvent.click(within(row).getByRole("button", { name: fill(t("chat.removeReference"), { id: 42 }) }));
  await waitFor(() => expect(inputBox().value).toBe("What's missing in "));
  expect(screen.queryByRole("group", { name: t("chat.referencing") })).toBeNull();
});

// --- @ mentions ---
const ANNA = { displayName: "Anna Svensson", uniqueName: "anna@contoso.com" };
const ANDERS = { displayName: "Anders Berg", uniqueName: "anders@contoso.com" };

test("@ suggestions: people from the people search, picking writes @name, a chip in Referencing and mentionedPeople in the request", async () => {
  const extrasSeen: unknown[] = [];
  const run = vi.fn(async function* (_m: ChatTurn[], _s: AbortSignal, extras?: unknown): AsyncIterable<SseChunk> {
    extrasSeen.push(extras);
    yield { type: "done" };
  });
  const suggestPeople = vi.fn(async () => [ANNA, ANDERS]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} suggestPeople={suggestPeople} />);
  typeInto("Assign #4 to @an");
  fireEvent.click(await screen.findByRole("option", { name: /@Anna Svensson/ }));
  expect(suggestPeople).toHaveBeenLastCalledWith("an");
  expect(inputBox().value).toBe("Assign #4 to @Anna Svensson ");
  expect(screen.queryByRole("listbox")).toBeNull();
  const row = screen.getByRole("group", { name: t("chat.referencing") });
  within(row).getByText(/@Anna Svensson/);
  // The text continues after the name: the list doesn't open again.
  typeInto("Assign #4 to @Anna Svensson and");
  await new Promise((r) => setTimeout(r, 250));
  expect(screen.queryByRole("listbox")).toBeNull();
  fireEvent.keyDown(inputBox(), { key: "Enter" });
  await waitFor(() => expect(run).toHaveBeenCalled());
  expect(extrasSeen[0]).toEqual(expect.objectContaining({ mentionedPeople: [ANNA] }));
});

test("@ suggestions: @me is first for an empty query and for 'm'; picking writes @me", async () => {
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} suggestPeople={async () => [ANNA]} />);
  typeInto("@");
  const first = (await screen.findAllByRole("option"))[0];
  expect(first.textContent).toContain("@me");
  typeInto("@m");
  fireEvent.click(await screen.findByRole("option", { name: /@me/ }));
  expect(inputBox().value).toBe("@me ");
});

test("@ suggestions: a person removed from the text isn't sent", async () => {
  const extrasSeen: unknown[] = [];
  const run = vi.fn(async function* (_m: ChatTurn[], _s: AbortSignal, extras?: unknown): AsyncIterable<SseChunk> {
    extrasSeen.push(extras);
    yield { type: "done" };
  });
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} suggestPeople={async () => [ANNA]} />);
  typeInto("@an");
  fireEvent.click(await screen.findByRole("option", { name: /@Anna/ }));
  typeInto("bye now");
  fireEvent.keyDown(inputBox(), { key: "Enter" });
  await waitFor(() => expect(run).toHaveBeenCalled());
  expect((extrasSeen[0] as { mentionedPeople?: unknown[] }).mentionedPeople ?? []).toEqual([]);
});

test("# suggestions: Escape and then send — the next message's # first in the box opens the list again", async () => {
  const run = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "done" };
  });
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} suggestWorkItems={async () => [EXPORT]} />);
  typeInto("#abc");
  fireEvent.keyDown(inputBox(), { key: "Escape" });
  fireEvent.keyDown(inputBox(), { key: "Enter" });
  await waitFor(() => expect(run).toHaveBeenCalled());
  await waitFor(() => expect(inputBox().value).toBe(""));
  typeInto("#ex");
  await screen.findByRole("option", { name: /#42/ });
});

test("# suggestions: the highlight follows the row when the search's matches arrive — Enter picks the highlighted one", async () => {
  let release: (r: (typeof EXPORT)[]) => void = () => {};
  const suggest = vi.fn((q: string) =>
    q === "4" ? new Promise<(typeof EXPORT)[]>((r) => (release = r)) : Promise.resolve(q === "a" ? [EXPORT] : [IMPORT]),
  );
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} suggestWorkItems={suggest} />);
  // Two work items in the conversation (#42 and #43) via two picks.
  typeInto("#a");
  fireEvent.click(await screen.findByRole("option", { name: /#42/ }));
  typeInto("#42 #b");
  fireEvent.click(await screen.findByRole("option", { name: /#43/ }));
  typeInto("#42 #43 #4");
  await screen.findByRole("option", { name: /#43/ });
  await waitFor(() => expect(suggest).toHaveBeenCalledWith("4"));
  fireEvent.keyDown(inputBox(), { key: "ArrowDown" });
  await waitFor(() => expect(screen.getByRole("option", { name: /#43/ }).getAttribute("aria-selected")).toBe("true"));
  release([{ id: 44, title: "Forty-four", type: "Task", state: "New" }]);
  await screen.findByRole("option", { name: /#44/ });
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.getByRole("option", { name: /#43/ }).getAttribute("aria-selected")).toBe("true");
  fireEvent.keyDown(inputBox(), { key: "Enter" });
  expect(inputBox().value).toBe("#42 #43 #43 ");
});

// --- Deferred minors (the final review) ---
test("@: New conversation forgets picked people — a hand-typed @name isn't sent", async () => {
  const extrasSeen: unknown[] = [];
  const run = vi.fn(async function* (_m: ChatTurn[], _s: AbortSignal, extras?: unknown): AsyncIterable<SseChunk> {
    extrasSeen.push(extras);
    yield { type: "delta", text: "ok" };
    yield { type: "done" };
  });
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} suggestPeople={async () => [ANNA]} />);
  typeInto("@an");
  fireEvent.click(await screen.findByRole("option", { name: /@Anna/ }));
  fireEvent.keyDown(inputBox(), { key: "Enter" });
  await screen.findByText("ok");
  fireEvent.click(screen.getByText(t("chat.newConversation")));
  typeInto("hi @Anna Svensson");
  fireEvent.keyDown(inputBox(), { key: "Escape" });
  fireEvent.keyDown(inputBox(), { key: "Enter" });
  await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
  expect((extrasSeen[1] as { mentionedPeople?: unknown }).mentionedPeople).toBeUndefined();
  expect(screen.queryByRole("group", { name: t("chat.referencing") })).toBeNull();
});

test("#: Escape with an open but empty list isn't swallowed", async () => {
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} suggestWorkItems={async () => []} />);
  typeInto("#zz");
  await new Promise((r) => setTimeout(r, 250));
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(fireEvent.keyDown(inputBox(), { key: "Escape" })).toBe(true); // not preventDefault
});

test("@: after a picked short name, a longer one with the same start can be searched", async () => {
  const suggestPeople = vi.fn(async (q: string) => (q.startsWith("Anna S") ? [ANNA] : [{ displayName: "Anna", uniqueName: "a@contoso.com" }]));
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} suggestPeople={suggestPeople} />);
  typeInto("@An");
  fireEvent.click(await screen.findByRole("option", { name: /^@Anna a@contoso/ }));
  typeInto("@Anna and @Anna S");
  await waitFor(() => expect(suggestPeople).toHaveBeenCalledWith("Anna S"));
  await screen.findByRole("option", { name: /@Anna Svensson/ });
});

test("@: two people with the same display name are both shown", async () => {
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} suggestPeople={async () => [ANNA, { ...ANNA, uniqueName: "anna.2@contoso.com" }]} />);
  typeInto("@an");
  await screen.findByRole("option", { name: /anna\.2@contoso\.com/ });
  expect(screen.getAllByRole("option", { name: /@Anna Svensson/ })).toHaveLength(2);
});

test("#: an error in the search gives no list and no unhandled error", async () => {
  render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} suggestWorkItems={() => Promise.reject(new Error("chunk"))} />);
  typeInto("#ex");
  await new Promise((r) => setTimeout(r, 300));
  expect(screen.queryByRole("listbox")).toBeNull();
});

// --- Proposal cards that survive the hub reloading ---
function remountable(chunks: SseChunk[], props: Partial<Parameters<typeof ChatPanel>[0]> = {}) {
  async function* run(): AsyncIterable<SseChunk> {
    for (const c of chunks) yield c;
    yield { type: "delta", text: "Here's the suggestion." };
    yield { type: "done" };
  }
  const base = {
    run,
    store: chatStore,
    projectId: "p-keep",
    saveDelayMs: 0,
    onApproveProposal: vi.fn(async () => {}),
    onCreateWorkItem: vi.fn(async (p: CreateProposal) => ({ id: 900, title: p.title, type: p.type, state: "New" })),
    onApplyLink: vi.fn(async () => {}),
    onCreateNode: vi.fn(),
    onApplyCustomField: vi.fn(async () => null),
    ...props,
  };
  return base;
}
const cardCount = (c: Element) => c.querySelectorAll(".proposal-msg").length;

test.each([
  ["field proposal", { type: "proposal", proposal: { workItemId: 7, field: "System.Title", newValue: "New title" } } as SseChunk],
  ["create proposal", { type: "create-proposal", createProposal: { type: "Task", title: "Substep" } } as SseChunk],
  ["move proposal", MOVE_CHUNK],
  ["link proposal", { type: "link-proposal", linkProposal: { sourceId: 2, targetId: 7, type: "child", action: "add" } } as SseChunk],
  ["custom field", CUSTOM_CHUNK],
  ["plan", { type: "plan-proposal", planProposal: CHAT_PLAN } as SseChunk],
  [
    "node proposal",
    { type: "node-proposal", nodeProposal: { kind: "iteration", parentPath: "P\\Release 2", name: "Sprint 7", startDate: "2026-11-02", finishDate: "2026-11-13" } } as SseChunk,
  ],
])("an untouched %s shows again after the hub has reloaded", async (_n, chunk) => {
  const props = remountable([chunk]);
  const first = render(<ChatPanel {...props} />);
  ask("suggest");
  await screen.findByText("Here's the suggestion.");
  await waitFor(() => expect(cardCount(first.container)).toBe(1));
  await new Promise((r) => setTimeout(r, 50));
  first.unmount();
  const again = render(<ChatPanel {...props} />);
  await waitFor(() => expect(cardCount(again.container)).toBe(1));
  sessionStorage.clear();
});

test("a restored field proposal is shown expired and can't be applied; an applied one comes back as Applied (phase D)", async () => {
  const props = remountable([{ type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "New text" } }]);
  const first = render(<ChatPanel {...props} />);
  ask("suggest");
  await screen.findByText("Here's the suggestion.");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  await waitFor(() => expect(props.onApproveProposal).toHaveBeenCalledTimes(1));
  await new Promise((r) => setTimeout(r, 50));
  first.unmount();
  render(<ChatPanel {...props} />);
  await screen.findByText(new RegExp(`^${tc("card.applied")}`));
  expect(screen.queryByText(t("preview.approve"))).toBeNull();
  sessionStorage.clear();
});

test("a discarded proposal comes back as Discarded, without buttons (phase D)", async () => {
  const props = remountable([{ type: "proposal", proposal: { workItemId: 7, field: "System.Title", newValue: "X" } }]);
  const first = render(<ChatPanel {...props} />);
  ask("suggest");
  fireEvent.click(await screen.findByText(t("chat.reject")));
  await new Promise((r) => setTimeout(r, 50));
  first.unmount();
  render(<ChatPanel {...props} />);
  await screen.findByText(tc("card.discarded"));
  expect(screen.queryByText(t("chat.reject"))).toBeNull();
  sessionStorage.clear();
});

test("a create card that has run isn't restored (no duplicates)", async () => {
  const props = remountable([
    { type: "create-proposal", createProposal: { type: "Task", title: "A" } },
    { type: "create-proposal", createProposal: { type: "Task", title: "B" } },
  ]);
  const first = render(<ChatPanel {...props} />);
  ask("create");
  fireEvent.click(await screen.findByRole("button", { name: "Create 2" }));
  await waitFor(() => expect(props.onCreateWorkItem).toHaveBeenCalledTimes(2));
  await new Promise((r) => setTimeout(r, 50));
  first.unmount();
  render(<ChatPanel {...props} />);
  await new Promise((r) => setTimeout(r, 100));
  expect(screen.queryByRole("button", { name: /^Create \d/ })).toBeNull();
  sessionStorage.clear();
});

// --- The final review: storage follows right away when a card becomes touched ---
// Phase D: every card is saved; "pending" = saved without a decision or a started write (restored as expired).
const pendingOf = (projectId: string) =>
  ((JSON.parse(stored(projectId) ?? "{}") as { cards?: { settled?: unknown; touched?: true }[] }).cards ?? []).filter((c) => !c.settled && !c.touched);

test("Create: storage marks the card touched the moment the write starts (no debounce)", async () => {
  let release: () => void = () => {};
  const onCreateWorkItem = vi.fn(
    (p: CreateProposal) => new Promise<{ id: number; title: string; type: string; state: string }>((r) => (release = () => r({ id: 1, title: p.title, type: p.type, state: "New" }))),
  );
  const props = remountable([{ type: "create-proposal", createProposal: { type: "Task", title: "Substep" } }], { saveDelayMs: 60_000, onCreateWorkItem });
  render(<ChatPanel {...props} />);
  ask("create");
  const create = await screen.findByRole("button", { name: /^Create( 1)?$/ });
  await screen.findByText("Here's the suggestion.");
  await waitFor(() => expect(screen.queryByTestId("chat-sending")).toBeNull());
  window.dispatchEvent(new Event("pagehide"));
  expect(pendingOf("p-keep")).toHaveLength(1);
  fireEvent.click(create);
  await waitFor(() => expect(onCreateWorkItem).toHaveBeenCalled());
  expect(pendingOf("p-keep")).toHaveLength(0);
  release();
  sessionStorage.clear();
});

test("field card: an Apply that fails (can be retried) makes the card touched — it isn't restored", async () => {
  const onApproveProposal = vi.fn(async () => {
    throw new Error("ADO 500");
  });
  const props = remountable([{ type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "Text" } }], { saveDelayMs: 60_000, onApproveProposal });
  render(<ChatPanel {...props} />);
  ask("suggest");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  await screen.findByText("ADO 500");
  window.dispatchEvent(new Event("pagehide"));
  expect(pendingOf("p-keep")).toHaveLength(0);
  sessionStorage.clear();
});

test("a response interrupted mid-stream saves its cards, which come back expired (never actionable)", async () => {
  const g = gated();
  render(<ChatPanel store={chatStore} run={g.run} projectId="p-keep" onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} />);
  ask("create");
  g.push({ type: "create-proposal", createProposal: { type: "Task", title: "Half" } });
  await screen.findByRole("button", { name: /^Create( 1)?$/ });
  window.dispatchEvent(new Event("pagehide"));
  expect(stored("p-keep")).toContain("create");
  expect(pendingOf("p-keep")).toHaveLength(1);
  g.finish();
  sessionStorage.clear();
});

// --- Code cards (phase 4): the code-card chunk ---

const fileCard = (key: string) => ({
  kind: "code-file",
  key,
  file: { repo: "r", branch: "main", path: "/a.cs", url: "https://ado/x", from: 1, to: 1, total: 1, lines: [{ n: 1, text: "x" }], truncated: false },
});

test("ChatPanel: a code-card chunk without a marker shows after the response; with a marker in the marker's place; survives a reload", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "code-card", codeCard: fileCard("kaaaaaa") } as unknown as SseChunk;
    yield { type: "code-card", codeCard: fileCard("kbbbbbb") } as unknown as SseChunk;
    yield { type: "code-card", codeCard: { key: "bad" } } as unknown as SseChunk;
    yield { type: "delta", text: "Before\n[card:kaaaaaa]\nAfter." };
    yield { type: "done" };
  }
  const first = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="pc" saveDelayMs={0} />);
  ask("where is the PDF created?");
  await waitFor(() => expect(first.container.querySelectorAll(".code-card")).toHaveLength(2));
  const order = () => {
    const bubble = first.container.querySelector(".bubble-md")!;
    return [...bubble.querySelectorAll(".code-card, p")].map((el) => (el.classList.contains("code-card") ? (el as HTMLElement).dataset.key : el.textContent));
  };
  expect(order()).toEqual(["Before", "kaaaaaa", "After.", "kbbbbbb"]);
  expect(first.container.textContent).not.toContain("[card:");
  await waitFor(() => expect(stored("pc")).toContain('"codeCards"'));
  first.unmount();
  const again = render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} projectId="pc" saveDelayMs={0} />);
  await waitFor(() => expect(again.container.querySelectorAll(".code-card")).toHaveLength(2));
});

test("ChatPanel: the list card (wi-list) shows in the marker's place and links the work items; without a marker it isn't shown", async () => {
  const list = (key: string) => ({ kind: "wi-list", key, total: 1, items: [{ id: 3, title: "Filter", type: "Bug", state: "New" }] });
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "code-card", codeCard: list("kaaaaaa") } as unknown as SseChunk;
    yield { type: "code-card", codeCard: list("kbbbbbb") } as unknown as SseChunk;
    yield { type: "delta", text: "[card:kaaaaaa]\nA bug is waiting." };
    yield { type: "done" };
  }
  const { container } = render(
    <ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={(id: number) => `https://ado/_workitems/edit/${id}`} />,
  );
  ask("my bugs?");
  await waitFor(() => expect(container.querySelectorAll(".code-card")).toHaveLength(1));
  expect((container.querySelector(".code-card") as HTMLElement).dataset.key).toBe("kaaaaaa");
  expect(container.querySelector(".code-wi-row a")?.getAttribute("href")).toBe("https://ado/_workitems/edit/3");
});

test("ChatPanel: an answer's bullet list of only #id references shows as the list card; the text around it stays", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield {
      type: "refs",
      refs: [
        { id: 54, title: "Earn points on every app order", type: "User Story", state: "New" },
        { id: 55, title: "Redeem points at checkout", type: "User Story", state: "New" },
      ],
    };
    yield { type: "delta", text: "The backlog has two items:\n\n- #54\n- #55\n\nBoth are new." };
    yield { type: "done" };
  }
  const { container } = render(
    <ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} workItemUrl={(id: number) => `https://ado/_workitems/edit/${id}`} />,
  );
  ask("what work items exist in the backlog?");
  await waitFor(() => expect(container.querySelector(".code-card.wi-list")).not.toBeNull());
  expect(container.querySelectorAll(".code-wi-row")).toHaveLength(2);
  expect(container.querySelector(".code-wi-row a")?.textContent).toBe("#54 Earn points on every app order");
  expect(container.querySelector(".bubble-md li:not(.code-wi-row)")).toBeNull();
  const text = container.querySelector(".bubble-md")!.textContent;
  expect(text).toContain("The backlog has two items:");
  expect(text).toContain("Both are new.");
});

test("ChatPanel: a list that only repeats the list card isn't shown (not after a reload either); a bullet with more stays", async () => {
  const list = { kind: "wi-list", key: "kaaaaaa", total: 2, items: [{ id: 3, title: "Filter", type: "Bug", state: "New" }, { id: 4, title: "Export", type: "Bug", state: "New" }] };
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "code-card", codeCard: list } as unknown as SseChunk;
    yield { type: "delta", text: "[card:kaaaaaa]\nHere are your bugs:\n- #3 — Bug: Filter\n- #4 — Bug: Export\n\nBoth are new.\n\n- #3 blocks the release" };
    yield { type: "done" };
  }
  const first = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="pl" saveDelayMs={0} />);
  ask("my bugs?");
  await waitFor(() => expect(first.container.querySelector(".code-card")).not.toBeNull());
  const shown = (c: Element) => c.querySelector(".bubble-md")!.textContent;
  // The hiding loads lazily, like the card.
  await waitFor(() => expect(shown(first.container)).not.toContain("Here are your bugs"));
  expect(first.container.querySelectorAll(".bubble-md li:not(.code-wi-row)")).toHaveLength(1);
  expect(shown(first.container)).toContain("Both are new.");
  expect(shown(first.container)).toContain("blocks the release");
  await waitFor(() => expect(stored("pl")).toContain('"codeCards"'));
  first.unmount();
  const again = render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} projectId="pl" saveDelayMs={0} />);
  await waitFor(() => expect(again.container.querySelector(".code-card")).not.toBeNull());
  await waitFor(() => expect(again.container.querySelectorAll(".bubble-md li:not(.code-wi-row)")).toHaveLength(1));
  expect(shown(again.container)).not.toContain("Here are your bugs");
});

// --- The AI service isn't responding (error codes, Try again, status line) ---

function scriptedRun(steps: SseChunk[][]) {
  const calls: ChatTurn[][] = [];
  const run = vi.fn((messages: ChatTurn[]) => {
    calls.push(messages);
    const chunks = steps[Math.min(calls.length - 1, steps.length - 1)];
    return (async function* () {
      for (const c of chunks) yield c;
    })();
  });
  return { run, calls };
}

test("AI error: Try again sends the same question again and replaces the failed turn", async () => {
  const { run, calls } = scriptedRun([
    [{ type: "error", code: "ai-unavailable", message: "The AI service can't be reached right now. Try again in a moment." }],
    [{ type: "delta", text: "It worked now." }, { type: "done" }],
  ]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("what's the status?");
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByText("It worked now.");
  expect(calls).toHaveLength(2);
  expect(calls[1].filter((m) => m.role === "user").map((m) => m.content)).toEqual(["what's the status?"]);
  expect(screen.getAllByText("what's the status?")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("AI errors that don't pass on their own (configuration, model, quota): no Try again button", async () => {
  for (const code of ["ai-configuration", "ai-model", "ai-quota"]) {
    const { run } = scriptedRun([[{ type: "error", code, message: `error ${code}` }]]);
    const { unmount } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
    ask("hi");
    await screen.findByText(`error ${code}`);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    unmount();
  }
});

test("too long question: the New conversation button in the error row", async () => {
  const { run } = scriptedRun([[{ type: "error", code: "ai-too-long", message: "The question and the conversation got too long for the model." }]]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  const btn = await screen.findByRole("button", { name: "Start a new conversation" });
  fireEvent.click(btn);
  await waitFor(() => expect(screen.queryByText("hi")).toBeNull());
});

test("overloaded with a wait time: Try again is disabled with a countdown and then released", async () => {
  const { run } = scriptedRun([[{ type: "error", code: "ai-overloaded", retryAfter: 1, message: "The AI service is temporarily overloaded. Try again in 1 seconds." }]]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  const btn = (await screen.findByRole("button", { name: /Try again \(1 s\)/ })) as HTMLButtonElement;
  expect(btn.disabled).toBe(true);
  await waitFor(() => expect((screen.getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false), { timeout: 2500 });
});

test("a started response interrupted by an AI error is marked Response interrupted.", async () => {
  const { run } = scriptedRun([
    [{ type: "delta", text: "First part" }, { type: "error", code: "ai-interrupted", message: "The response was interrupted because the AI service stopped responding. Try again." }],
  ]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("hi");
  await screen.findByText("First part");
  expect(await screen.findByText(t("chat.interrupted"))).toBeTruthy();
});


test("Try again only removes the failed question and response, never trace turns from completed changes", async () => {
  const { run, calls } = scriptedRun([
    [createProposalChunk, { type: "delta", text: "Partial answer" }, { type: "error", code: "ai-interrupted", message: "The response was interrupted because the AI service stopped responding. Try again." }],
    [{ type: "delta", text: "Done now." }, { type: "done" }],
  ]);
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn(async () => created77)} />);
  ask("create a task");
  await screen.findByText("Partial answer");
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await screen.findByText(t("chat.created"));
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByText("Done now.");
  expect([...container.querySelectorAll(".msg-outcome")].some((b) => b.textContent?.startsWith("Created "))).toBe(true);
  expect(screen.queryByText("Partial answer")).toBeNull();
  const resent = calls[1];
  expect(resent.filter((m) => m.role === "user").map((m) => m.content)).toEqual(["create a task"]);
  expect(resent.some((m) => m.role === "assistant" && m.content.startsWith("Created "))).toBe(true);
});

test("reply suggestions: removed when a change has been completed (they described the state before the change)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield createProposalChunk;
    yield { type: "delta", text: "The suggestion must be approved." };
    yield { type: "reply-suggestions", replySuggestions: ["Add another task"] };
    yield { type: "done" };
  }
  const { container } = render(
    <ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn(async () => created77)} />,
  );
  ask("create a task");
  fireEvent.click(await screen.findByRole("button", { name: t("chat.create") }));
  await screen.findByText(t("chat.created"));
  await waitFor(() => expect([...container.querySelectorAll(".msg-outcome")].some((b) => b.textContent?.startsWith("Created "))).toBe(true));
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.queryByRole("button", { name: "Add another task" })).toBeNull();
});

// --- UX redesign (X1, X5): answers without bubbles, one avatar per turn, outcomes in the card ---

test("X5: after Apply the outcome shows in the card; the trace line stays hidden while the card is there (phase D)", async () => {
  const run = vi.fn((m: ChatTurn[]) =>
    (async function* (): AsyncIterable<SseChunk> {
      if (m.length === 1) yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new" } };
      yield { type: "delta", text: `answer${m.length}` };
      yield { type: "done" };
    })(),
  );
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn(async () => {})} />);
  ask("change");
  await screen.findByText("answer1");
  fireEvent.click(await screen.findByText(t("preview.approve")));
  // The card stays in place with its outcome in the header.
  await waitFor(() => expect(container.querySelector(".proposal.is-done .proposal-outcome")?.textContent).toContain("updated on"));
  const line = screen.getByText("Updated the description on #7.").closest(".msg")!;
  expect(line.hasAttribute("hidden")).toBe(true);
  ask("thanks");
  // The history sent: question, answer, the trace line, the new question.
  await screen.findByText("answer4");
  // Phase D: the card stays and keeps showing the outcome, so the line stays hidden (the model still gets it).
  expect(screen.getByText("Updated the description on #7.").closest(".msg")!.hasAttribute("hidden")).toBe(true);
  expect(run.mock.calls[1][0].some((m) => m.content === "Updated the description on #7.")).toBe(true);
  expect(container.querySelector(".msg-trace .bubble")).toBeNull();
});

test("X1: one avatar per assistant turn — the proposal card and a following answer continue the column", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 7, field: "System.Description", newValue: "new" } };
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("change");
  await screen.findByText("answer");
  await screen.findByText(isCardTitle);
  expect(container.querySelectorAll(".chat-thread .msg-avatar")).toHaveLength(1);
  // The answer is plain text in the column (the bubble class carries no frame); the user's message is a bubble.
  expect(screen.getByText("answer").closest(".msg")?.getAttribute("data-role")).toBe("assistant");
  expect(container.querySelector('.msg[data-role="user"] .bubble')?.textContent).toBe("change");
});

test("two Assigned To changes in one answer: ONE table card; Apply 2 writes both, one at a time, with a trace turn each", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 51, field: "System.AssignedTo", newValue: "anna.svensson@contoso.com", displayName: "Anna Svensson" } };
    yield { type: "proposal", proposal: { workItemId: 57, field: "System.AssignedTo", newValue: "anna.svensson@contoso.com", displayName: "Anna Svensson" } };
    yield { type: "done" };
  }
  const writes: number[] = [];
  let active = 0;
  const onApproveProposal = vi.fn(async (p: { workItemId: number }) => {
    active++;
    expect(active).toBe(1);
    writes.push(p.workItemId);
    await Promise.resolve();
    active--;
  });
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("assign them to me");
  const apply = await screen.findByRole("button", { name: fill(tc("chat.applyN"), { n: 2 }) });
  expect(container.querySelectorAll(".change-table")).toHaveLength(1);
  fireEvent.click(apply);
  await waitFor(() => expect(writes).toEqual([51, 57]));
  await waitFor(() => expect(container.querySelectorAll("tbody .is-ok")).toHaveLength(2));
});


test("a run that throws mid-answer shows the generic error and marks the answer interrupted", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Half an answer" };
    throw new Error("network went away");
  }
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hello" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  expect(await screen.findByText(t("error.generic"))).toBeTruthy();
  expect(screen.getByText("Half an answer")).toBeTruthy();
  expect(screen.getByText(t("chat.interrupted"))).toBeTruthy();
  expect(screen.queryByTestId("chat-sending")).toBeNull();
  log.mockRestore();
});

test("a run that throws after Stop shows no error", async () => {
  let fail!: (e: Error) => void;
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "Started" };
    await new Promise((_, reject) => (fail = reject));
  }
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} projectId="p1" />);
    fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hello" } });
    fireEvent.click(screen.getByText(t("chat.send")));
    await screen.findByText("Started");
    vi.setSystemTime(Date.now() + 5000);
    fireEvent.click(screen.getByText(t("chat.stop")));
    fail(new DOMException("aborted", "AbortError"));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(t("error.generic"))).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("screen readers: one status outside the log announces when an answer is ready (not after an error)", async () => {
  const g = gated();
  const { container } = render(<ChatPanel store={chatStore} run={g.run} onApproveProposal={vi.fn()} />);
  const live = container.querySelector("[data-testid=chat-announce]")!;
  expect(live.getAttribute("role")).toBe("status");
  expect(live.closest(".chat-log")).toBeNull();
  expect(live.textContent).toBe("");
  ask("hi");
  await screen.findByTestId("chat-sending");
  g.push({ type: "delta", text: "Hello there" });
  await screen.findByText("Hello there");
  expect(live.textContent).toBe("");
  g.push({ type: "done" });
  g.finish();
  await waitFor(() => expect(live.textContent).toBe(t("chat.answerReady")));
});

test("an outcome line goes to the engine marked as a trace, so it is shortened in any language", () => {
  expect(
    toChatTurns([
      { role: "user", content: "Stäng #1", at: 1 },
      { role: "assistant", content: "Ändrade State på #1 till Klar.", at: 2, trace: true, card: 3 },
    ]),
  ).toEqual([
    { role: "user", content: "Stäng #1" },
    { role: "assistant", content: "Ändrade State på #1 till Klar.", trace: true },
  ]);
});
