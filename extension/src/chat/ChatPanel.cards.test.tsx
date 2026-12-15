import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import { ChatPanel } from "./ChatPanel";
import { chatStore } from "./chat-persistence";
import type { ChatTurn, SseChunk } from "@boardmate/shared";
import { t } from "../i18n/en-chat-lazy";
import { fill, t as tc } from "../i18n/en-cards";
import { t as tp } from "../i18n/en-plan";

// Phase D: every proposal card stays in the conversation in its original look; the buttons give way to a status line.

function ask(text: string) {
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: text } });
  fireEvent.click(screen.getByText(t("chat.send")));
}

/** One list of chunks per answer; every answer ends with "answer<n>" and done. The histories sent are kept. */
function answers(...steps: SseChunk[][]) {
  const seen: ChatTurn[][] = [];
  let n = 0;
  const run = (messages: ChatTurn[]) => {
    seen.push(messages);
    const step = steps[n++] ?? [];
    const i = n;
    return (async function* (): AsyncIterable<SseChunk> {
      for (const c of step) yield c;
      yield { type: "delta", text: `answer${i}` };
      yield { type: "done" };
    })();
  };
  return { run, seen };
}

const field = (workItemId: number, newValue: string, f = "System.Description"): SseChunk => ({
  type: "proposal",
  proposal: { workItemId, field: f, newValue },
});
/** A clock that moves a second per call (two questions never share a time). */
const clock = () => {
  let ms = Date.UTC(2026, 9, 28, 12, 5);
  return () => (ms += 1000);
};
const cardOf = (text: string) => screen.getByText(text).closest(".proposal-msg") as HTMLElement;

test("a discarded card stays after the next answer in its original look, dimmed, with 'Discarded' and no buttons", async () => {
  const { run } = answers([field(7, "the new text")], []);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("one");
  await screen.findByText("answer1");
  fireEvent.click(await screen.findByRole("button", { name: t("chat.reject") }));
  ask("two");
  await screen.findByText("answer2");
  const card = cardOf("the new text");
  expect(card.className).toContain("is-dim");
  within(card).getByText(tc("card.discarded"));
  expect(within(card).queryByRole("button", { name: t("preview.approve") })).toBeNull();
  expect(within(card).queryByRole("button", { name: t("chat.reject") })).toBeNull();
});

test("an applied card stays with 'Applied' and the time; the trace turn is still sent to the model but not shown while the card is", async () => {
  const onApproveProposal = vi.fn(async () => {});
  const { run, seen } = answers([field(7, "the new text")], []);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} now={clock()} />);
  ask("one");
  await screen.findByText("answer1");
  fireEvent.click(await screen.findByRole("button", { name: t("preview.approve") }));
  await waitFor(() => expect(onApproveProposal).toHaveBeenCalledTimes(1));
  ask("two");
  await screen.findByText("answer2");
  const card = cardOf("the new text");
  const status = within(card).getByText(new RegExp(`^${tc("card.applied")}`));
  expect(status.closest(".card-status")?.querySelector("time")).not.toBeNull();
  expect(within(card).queryByRole("button", { name: t("preview.approve") })).toBeNull();
  // The model still learns what was applied: the trace turn is in the history.
  const trace = seen[1].find((m) => m.role === "assistant" && m.content.includes("#7") && m.content !== "answer1");
  expect(trace).toBeTruthy();
  // …but the compact trace line isn't shown while the card shows the outcome.
  expect(document.querySelector(".msg-trace:not([hidden])")).toBeNull();
});

test("a newer answer with a suggestion for the same work item and field replaces the old card; other targets stay actionable", async () => {
  const onApproveProposal = vi.fn(async () => {});
  const { run } = answers([field(7, "first try"), field(8, "other item")], [field(7, "second try")]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("one");
  await screen.findByText("answer1");
  await screen.findByText("first try");
  ask("better");
  await screen.findByText("answer2");
  await screen.findByText("second try");
  const old = cardOf("first try");
  within(old).getByText(tc("card.replaced"));
  expect(old.className).toContain("is-dim");
  expect(within(old).queryByRole("button", { name: t("preview.approve") })).toBeNull();
  // Another target from the old answer can still be applied.
  const other = cardOf("other item");
  fireEvent.click(within(other).getByRole("button", { name: t("preview.approve") }));
  await waitFor(() => expect(onApproveProposal).toHaveBeenCalledWith(expect.objectContaining({ workItemId: 8 })));
  // The new card is actionable.
  within(cardOf("second try")).getByRole("button", { name: t("preview.approve") });
});

test("each answer's cards stay under that answer, before the next question", async () => {
  const { run } = answers([field(7, "card one")], [field(8, "card two")]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("question one");
  await screen.findByText("card one");
  await screen.findByText("answer1");
  ask("question two");
  await screen.findByText("card two");
  const order = (a: Node, b: Node) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
  expect(order(screen.getByText("card one"), screen.getByText("question two"))).toBeTruthy();
  expect(order(screen.getByText("question two"), screen.getByText("card two"))).toBeTruthy();
});

const plan = (title: string): SseChunk => ({
  type: "plan-proposal",
  planProposal: {
    summary: title,
    rows: 0,
    steps: [{ kind: "create", proposal: { type: "Task", title } }],
  },
} as unknown as SseChunk);

test("a new plan replaces an older plan that wasn't run", async () => {
  const { run } = answers([plan("Plan A")], [plan("Plan B")]);
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} />);
  ask("plan");
  await screen.findByText("answer1");
  await screen.findByRole("button", { name: tp("plan.run") });
  ask("another plan");
  await screen.findByText("answer2");
  await waitFor(() => expect(screen.getAllByText(tc("card.replaced"))).toHaveLength(1));
  const msgs = [...container.querySelectorAll(".proposal-msg")];
  expect(msgs[0].className).toContain("is-dim");
  expect(within(msgs[0] as HTMLElement).queryByRole("button", { name: tp("plan.run") })).toBeNull();
  expect(within(msgs[1] as HTMLElement).queryByText(tc("card.replaced"))).toBeNull();
});

test("more than 30 cards: the oldest collapse to a one-line summary", async () => {
  const many = Array.from({ length: 32 }, (_, i) => field(100 + i, `value ${i}`));
  const { run } = answers(many.slice(0, 16), many.slice(16));
  const { container } = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  ask("one");
  await screen.findByText("answer1");
  await screen.findByText("value 0");
  ask("two");
  await screen.findByText("answer2");
  await waitFor(() => expect(container.querySelectorAll(".card-summary")).toHaveLength(2));
  expect(screen.queryByText("value 0")).toBeNull();
  expect(screen.queryByText("value 1")).toBeNull();
  screen.getByText("value 2");
});

test("a link card, once applied, stays with 'Applied' and links to the work items", async () => {
  const onApplyLink = vi.fn(async () => {});
  const { run } = answers([{ type: "link-proposal", linkProposal: { sourceId: 3, targetId: 4, type: "related", action: "add" } }], []);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} onApplyLink={onApplyLink} workItemUrl={(id) => `https://ado/${id}`} />);
  ask("link");
  await screen.findByText("answer1");
  fireEvent.click(await screen.findByRole("button", { name: t("preview.approve") }));
  await waitFor(() => expect(onApplyLink).toHaveBeenCalled());
  ask("next");
  await screen.findByText("answer2");
  const status = await waitFor(() => {
    const el = document.querySelector(".card-status") as HTMLElement | null;
    expect(el).not.toBeNull();
    return el!;
  });
  expect(status.textContent).toContain(tc("card.applied"));
  expect([...status.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["https://ado/3", "https://ado/4"]);
});

// --- Part 2: the cards and their status survive a reload ---

import { chatStorageKey } from "./chat-persistence";

/** Renders, runs the answers, unloads (pagehide) and renders again from storage. */
async function reloadAfter(steps: SseChunk[][], act: () => Promise<void>, props: Record<string, unknown> = {}) {
  const { run } = answers(...steps);
  const first = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn(async () => {})} projectId="pd" saveDelayMs={0} now={clock()} {...props} />);
  await act();
  window.dispatchEvent(new Event("pagehide"));
  first.unmount();
  return render(<ChatPanel store={chatStore} run={answers().run} onApproveProposal={vi.fn()} projectId="pd" saveDelayMs={0} {...props} />);
}

test("after a reload: applied, discarded, replaced and never-decided cards come back with their status and no buttons", async () => {
  sessionStorage.clear();
  const onApplyLink = vi.fn(async () => {});
  await reloadAfter(
    [[field(1, "will apply"), field(2, "will discard"), field(3, "old one")], [field(3, "new one"), field(4, "never decided")]],
    async () => {
      ask("one");
      await screen.findByText("will apply");
      fireEvent.click(within(cardOf("will apply")).getByRole("button", { name: t("preview.approve") }));
      fireEvent.click(within(cardOf("will discard")).getByRole("button", { name: t("chat.reject") }));
      await screen.findByText(new RegExp(`^${tc("card.applied")}`));
      await screen.findByText("answer1");
      ask("two");
      await screen.findByText("never decided");
    },
    { onApplyLink },
  );
  await screen.findByText("will apply");
  within(cardOf("will apply")).getByText(new RegExp(`^${tc("card.applied")}`));
  within(cardOf("will discard")).getByText(tc("card.discarded"));
  within(cardOf("old one")).getByText(tc("card.replaced"));
  within(cardOf("never decided")).getByText(tc("card.expired"));
  // Nothing restored can be applied: no Apply or Discard anywhere.
  expect(screen.queryByRole("button", { name: t("preview.approve") })).toBeNull();
  expect(screen.queryByRole("button", { name: t("chat.reject") })).toBeNull();
});

test("after a reload: a card whose write was in flight says it may have been applied", async () => {
  sessionStorage.clear();
  await reloadAfter(
    [[field(1, "in flight")]],
    async () => {
      ask("one");
      await screen.findByText("in flight");
      fireEvent.click(screen.getByRole("button", { name: t("preview.approve") }));
    },
    { onApproveProposal: vi.fn(() => new Promise(() => {})) },
  );
  within(await waitFor(() => cardOf("in flight"))).getByText(tc("card.uncertain"));
});

test("a restored card whose payload fails the card's check is never shown", async () => {
  sessionStorage.setItem(
    chatStorageKey("pd"),
    JSON.stringify({
      v: 1,
      history: [
        { role: "user", content: "q", at: 1 },
        { role: "assistant", content: "a", at: 2 },
      ],
      refs: [],
      types: [],
      cards: [
        { key: 1, at: 1, chunks: [{ type: "create-proposal", createProposal: { type: "Task" } }] },
        { key: 2, at: 1, chunks: [field(5, "valid one")] },
      ],
    }),
  );
  const { container } = render(<ChatPanel store={chatStore} run={answers().run} onApproveProposal={vi.fn()} onCreateWorkItem={vi.fn()} projectId="pd" />);
  await screen.findByText("valid one");
  expect(container.querySelectorAll(".proposal-msg")).toHaveLength(1);
  within(cardOf("valid one")).getByText(tc("card.expired"));
});

// --- Review fixes ---

const assign = (workItemId: number, who: string): SseChunk => ({
  type: "proposal",
  proposal: { workItemId, field: "System.AssignedTo", newValue: `${who}@example.com`, displayName: who },
});

test("a replaced change in a grouped table is never written: the old answer's table applies only what's still current", async () => {
  const onApproveProposal = vi.fn(async (_p: { workItemId: number; newValue: string }) => {});
  const { run } = answers([assign(51, "Old"), assign(57, "Old"), assign(60, "Old")], [assign(51, "New")]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={onApproveProposal} />);
  ask("one");
  await screen.findByText("answer1");
  ask("two");
  await screen.findByText("answer2");
  // The old table now holds #57 and #60; the stale #51 is its own locked, replaced card.
  const applyOld = await screen.findByRole("button", { name: fill(tc("chat.applyN"), { n: 2 }) });
  fireEvent.click(applyOld);
  await waitFor(() => expect(onApproveProposal).toHaveBeenCalledTimes(2));
  expect(onApproveProposal.mock.calls.map(([p]) => [p.workItemId, p.newValue])).toEqual([
    [57, "Old@example.com"],
    [60, "Old@example.com"],
  ]);
  expect(screen.getAllByText(tc("card.replaced"))).toHaveLength(1);
});

import { bindReachCards } from "./ReachCards";

const COMMENT = (text: string): SseChunk => ({ type: "comment-proposal", commentProposal: { workItemId: 5, text, mentions: [] } } as unknown as SseChunk);
const hangingReach = () =>
  bindReachCards(
    { baseUrl: async () => "https://ado/org", projectId: "p", getToken: async () => "tok" },
    {
      postComment: vi.fn(() => new Promise<void>(() => {})),
      applyArtifactLink: vi.fn(async () => {}),
      addTestCasesToSuite: vi.fn(async () => {}),
      createTestSuite: vi.fn(async () => 1),
      writeWikiPage: vi.fn(async () => {}),
    },
  );

test("a reach card mid-write: New conversation is disabled, a newer same-target card doesn't mark it replaced", async () => {
  const { run } = answers([COMMENT("first")], [COMMENT("second")]);
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} reachCards={hangingReach()} />);
  ask("comment");
  await screen.findByText("answer1");
  fireEvent.click(await screen.findByRole("button", { name: t("preview.approve") }));
  await waitFor(() => expect((screen.getByText(t("chat.newConversation")).closest("button") as HTMLButtonElement).disabled).toBe(true));
  ask("another");
  await screen.findByText("second");
  expect(screen.queryByText(tc("card.replaced"))).toBeNull();
});

test("a reach card whose write was in flight at a reload says it may have been applied", async () => {
  sessionStorage.clear();
  const Reach = hangingReach();
  const { run } = answers([COMMENT("in flight")]);
  const first = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} reachCards={Reach} projectId="pd" saveDelayMs={0} />);
  ask("comment");
  await screen.findByText("answer1");
  fireEvent.click(await screen.findByRole("button", { name: t("preview.approve") }));
  window.dispatchEvent(new Event("pagehide"));
  first.unmount();
  render(<ChatPanel store={chatStore} run={answers().run} onApproveProposal={vi.fn()} reachCards={Reach} projectId="pd" />);
  await screen.findByText(tc("card.uncertain"));
});
