import { test, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import { ChatPanel } from "./ChatPanel";
import { chatStore } from "./chat-persistence";
import type { ChatTurn, SseChunk } from "@boardmate/shared";
import { t } from "../i18n/en-chat-lazy";
import { fill, t as tc } from "../i18n/en-ask";
import { QuestionCard } from "./QuestionCard";

// Phase D: the assistant's structured questions (ask_user) as a question card.

beforeEach(() => sessionStorage.clear());

const CARD = {
  questions: [
    { title: "Which type should the children be?", hint: "The types #52 can have as children.", kind: "single", options: [{ label: "Tasks", sub: "Work for developers" }, { label: "User Stories" }] },
    { title: "What should they cover?", kind: "multi", options: [{ label: "App" }, { label: "Kitchen display" }, { label: "Backend" }] },
  ],
};
const asking: SseChunk = { type: "question-card", questionCard: CARD } as SseChunk;

function setup(first: SseChunk[] = [asking], props: Record<string, unknown> = {}) {
  const seen: ChatTurn[][] = [];
  const run = (m: ChatTurn[]) => {
    seen.push(m);
    const n = seen.length;
    return (async function* (): AsyncIterable<SseChunk> {
      if (n === 1) {
        yield { type: "delta", text: "A few questions first." };
        yield* first;
      } else yield { type: "delta", text: `answer${n}` };
      yield { type: "done" };
    })();
  };
  let ms = Date.UTC(2026, 9, 28, 21, 6);
  const utils = render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} questionCard={QuestionCard} now={() => (ms += 1000)} {...props} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "Break down #52" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  return { seen, ...utils };
}
const card = () => screen.getByRole("region", { name: tc("ask.title") });
const btn = (name: string) => within(card()).getByRole("button", { name });

test("the card: Question n of N, options as radio cards with Other, Back/Skip/Next; Send answers posts a readable message", async () => {
  const { seen } = setup();
  await screen.findByText("Which type should the children be?");
  within(card()).getByText(fill(tc("ask.progress"), { n: 1, total: 2 }));
  const radios = within(card()).getAllByRole("radio");
  expect(radios.map((r) => (r as HTMLInputElement).labels?.[0]?.textContent)).toEqual(["TasksWork for developers", "User Stories", `${tc("ask.other")}${tc("ask.otherSub")}`]);
  expect((btn(tc("ask.back")) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(radios[2]);
  fireEvent.input(within(card()).getByLabelText(tc("ask.yourAnswer")), { target: { value: "Bugs, please" } });
  fireEvent.click(btn(tc("ask.next")));
  within(card()).getByText(fill(tc("ask.progress"), { n: 2, total: 2 }));
  const boxes = within(card()).getAllByRole("checkbox");
  fireEvent.click(boxes[0]);
  fireEvent.click(boxes[2]);
  fireEvent.click(btn(tc("ask.send")));
  await waitFor(() => expect(seen).toHaveLength(2));
  expect(seen[1].at(-1)).toEqual({
    role: "user",
    content: "Answers:\n1. Which type should the children be? Bugs, please\n2. What should they cover? App, Backend",
  });
  // The card stays with the answers: "Answered · time".
  const done = await screen.findByRole("region", { name: tc("ask.title") });
  within(done).getByText(new RegExp(`^${tc("ask.answered")}`));
  within(done).getByText("App, Backend");
  expect(within(done).queryByRole("radio")).toBeNull();
});

test("Skip lets the assistant decide; Back returns to the previous question with its choice", async () => {
  const { seen } = setup();
  await screen.findByText("Which type should the children be?");
  fireEvent.click(within(card()).getAllByRole("radio")[1]);
  fireEvent.click(btn(tc("ask.next")));
  fireEvent.click(btn(tc("ask.back")));
  expect((within(card()).getAllByRole("radio")[1] as HTMLInputElement).checked).toBe(true);
  fireEvent.click(btn(tc("ask.next")));
  fireEvent.click(btn(tc("ask.skip")));
  await waitFor(() => expect(seen).toHaveLength(2));
  expect(seen[1].at(-1)?.content).toBe("Answers:\n1. Which type should the children be? User Stories\n2. What should they cover? Skipped — you decide.");
  await screen.findByText(tc("ask.skipped"));
});

test("Cancel questions: the card stays as Cancelled and nothing is sent", async () => {
  const { seen } = setup();
  await screen.findByText("Which type should the children be?");
  fireEvent.click(btn(tc("ask.cancel")));
  within(card()).getByText(tc("ask.cancelled"));
  within(card()).getByText(fill(tc("ask.count"), { n: 2 }));
  await new Promise((r) => setTimeout(r, 20));
  expect(seen).toHaveLength(1);
});

test("keys inside the card: a digit picks, Enter goes on, Esc cancels; the same keys elsewhere do nothing to the card", async () => {
  setup();
  await screen.findByText("Which type should the children be?");
  // Outside the card (the composer): nothing happens to the card.
  fireEvent.keyDown(screen.getByPlaceholderText(t("chat.answerOwnWords")), { key: "Escape" });
  fireEvent.keyDown(document.body, { key: "2" });
  expect(within(card()).getAllByRole("radio").some((r) => (r as HTMLInputElement).checked)).toBe(false);
  const first = within(card()).getAllByRole("radio")[0];
  fireEvent.keyDown(first, { key: "2" });
  expect((within(card()).getAllByRole("radio")[1] as HTMLInputElement).checked).toBe(true);
  fireEvent.keyDown(first, { key: "Enter" });
  within(card()).getByText(fill(tc("ask.progress"), { n: 2, total: 2 }));
  fireEvent.keyDown(within(card()).getAllByRole("checkbox")[0], { key: "Escape" });
  within(card()).getByText(tc("ask.cancelled"));
});

test("answering in the composer instead: the card becomes 'Answered in the chat'", async () => {
  const { seen } = setup();
  await screen.findByText("Which type should the children be?");
  await screen.findByText("A few questions first.");
  const box = screen.getByPlaceholderText(t("chat.answerOwnWords"));
  fireEvent.input(box, { target: { value: "Just tasks, all in the app" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(seen).toHaveLength(2));
  within(await screen.findByRole("region", { name: tc("ask.title") })).getByText(tc("ask.chat"));
});

test("an invalid question card is never shown", async () => {
  setup([{ type: "question-card", questionCard: { questions: [{ title: "Q", kind: "single", options: [{ label: "Only one" }] }] } } as SseChunk]);
  await screen.findByText("A few questions first.");
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.queryByRole("region", { name: tc("ask.title") })).toBeNull();
});

test("after a reload: an unanswered card comes back as not answered, without choices", async () => {
  const props = { projectId: "pq", saveDelayMs: 0 };
  const first = setup([asking], props);
  await screen.findByText("Which type should the children be?");
  await screen.findByText("A few questions first.");
  window.dispatchEvent(new Event("pagehide"));
  first.unmount();
  const again = render(<ChatPanel store={chatStore} run={vi.fn()} onApproveProposal={vi.fn()} questionCard={QuestionCard} {...props} />);
  within(await screen.findByRole("region", { name: tc("ask.title") })).getByText(tc("ask.expired"));
  expect(screen.queryByRole("radio")).toBeNull();
  again.unmount();
});

test("without the question card part (the sidebar) no card is shown and the composer stays as it was", async () => {
  const seen: ChatTurn[][] = [];
  const run = (m: ChatTurn[]) => {
    seen.push(m);
    return (async function* (): AsyncIterable<SseChunk> {
      yield { type: "delta", text: "Questions." };
      yield asking;
      yield { type: "done" };
    })();
  };
  render(<ChatPanel store={chatStore} run={run} onApproveProposal={vi.fn()} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hi" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("Questions.");
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.queryByRole("region", { name: tc("ask.title") })).toBeNull();
});

test("IME: Enter while composing (or keyCode 229) neither goes on nor sends", async () => {
  setup();
  await screen.findByText("Which type should the children be?");
  const first = within(card()).getAllByRole("radio")[0];
  fireEvent.keyDown(first, { key: "Enter", isComposing: true });
  fireEvent.keyDown(first, { key: "Enter", keyCode: 229 });
  within(card()).getByText(fill(tc("ask.progress"), { n: 1, total: 2 }));
});
