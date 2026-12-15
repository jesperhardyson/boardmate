import { test, expect, beforeEach } from "vitest";
import { chatStorageKey, loadChat, saveChat, MAX_PERSISTED_CHARS, type PersistedCard, type PersistedChat } from "./chat-persistence";

// Phase D: cards and their status are saved with the conversation (sessionStorage) and checked again on read like any
// untrusted stored data: a broken card is dropped, the rest of the chat is kept.

beforeEach(() => sessionStorage.clear());

const history = [
  { role: "user" as const, content: "q", at: 1000 },
  { role: "assistant" as const, content: "a", at: 1001 },
];
const base: PersistedChat = { history, refs: [], types: [] };
const field = (newValue: string) => ({ type: "proposal" as const, proposal: { workItemId: 7, field: "System.Description", newValue } });
const card = (key: number, extra: Partial<PersistedCard> = {}): PersistedCard => ({ key, at: 1000, chunks: [field(`v${key}`)], ...extra });
const raw = (cards: unknown) => sessionStorage.setItem(chatStorageKey("p"), JSON.stringify({ v: 1, history, refs: [], types: [], cards }));

test("cards are saved with their status and read back", () => {
  const cards = [
    card(1, { settled: { status: "applied", at: 1500, ids: [7] }, status: "applied" }),
    card(2, { settled: { status: "discarded" } }),
    card(3),
    card(4, { touched: true }),
    { key: 5, at: 1000, chunks: [{ type: "node-proposal", nodeProposal: { kind: "area", parentPath: "P", name: "A" } }], status: "created", created: { path: "P\\A" }, settled: { status: "applied", at: 2, paths: [{ kind: "area", path: "P\\A" }] } },
  ] as PersistedCard[];
  saveChat("p", { ...base, cards });
  expect(loadChat("p")?.cards).toEqual(cards);
});

test("a broken card is dropped, the others and the chat are kept", () => {
  raw([
    card(1),
    { ...card(2), key: -1 },
    { ...card(3), key: 1.5 },
    { ...card(4), at: "x" },
    { ...card(5), chunks: [] },
    { ...card(6), chunks: [{ type: "delta", text: "no" }] },
    { ...card(7), chunks: [{ type: "proposal", proposal: "text" }] },
    { ...card(8), settled: { status: "done" } },
    { ...card(9), settled: { status: "applied", ids: [0] } },
    { ...card(10), settled: { status: "applied", ids: Array.from({ length: 60 }, (_, i) => i + 1) } },
    { ...card(11), settled: { status: "applied", paths: [{ kind: "team", path: "x" }] } },
    { ...card(12), status: "<img>" },
    { ...card(13), created: { path: 5 } },
    { ...card(14), plan: "no" },
    card(1), // the same key twice: the second is dropped
    "junk",
    null,
    card(15, { settled: { status: "applied", at: 5, ids: [1, 2] } }),
  ]);
  const loaded = loadChat("p");
  expect(loaded?.history).toHaveLength(2);
  expect(loaded?.cards?.map((c) => c.key)).toEqual([1, 15]);
});

test("cards that aren't a list, or a card too large, never break the chat", () => {
  raw("nope");
  expect(loadChat("p")?.history).toHaveLength(2);
  expect(loadChat("p")?.cards).toBeUndefined();
  raw([card(1, { chunks: [field("x".repeat(41_000))] }), card(2)]);
  expect(loadChat("p")?.cards?.map((c) => c.key)).toEqual([2]);
});

test("only the newest 30 cards are saved whole; older ones as a one-line summary (type and status)", () => {
  const cards = Array.from({ length: 33 }, (_, i) => card(i, { settled: i === 0 ? { status: "applied", at: 9 } : undefined }));
  saveChat("p", { ...base, cards });
  const loaded = loadChat("p")!.cards!;
  expect(loaded).toHaveLength(33);
  expect(loaded[0]).toEqual({ key: 0, at: 1000, chunks: [], kind: "proposal", settled: { status: "applied", at: 9 } });
  expect(loaded.slice(0, 3).every((c) => c.chunks.length === 0)).toBe(true);
  expect(loaded.slice(3).every((c) => c.chunks.length === 1)).toBe(true);
});

test("over the size cap, cards become summaries before any turn is dropped", () => {
  const long = Array.from({ length: 8 }, (_, i) => card(i, { chunks: [field("x".repeat(30_000))] }));
  saveChat("p", { ...base, cards: long });
  expect(sessionStorage.getItem(chatStorageKey("p"))!.length).toBeLessThanOrEqual(MAX_PERSISTED_CHARS);
  const loaded = loadChat("p")!;
  expect(loaded.history).toHaveLength(2);
  expect(loaded.cards).toHaveLength(8);
  expect(loaded.cards!.some((c) => c.chunks.length === 0)).toBe(true);
});

test("a trace turn keeps its card key; a malformed one is dropped from the turn", () => {
  saveChat("p", { ...base, history: [...history, { role: "assistant", content: "Changed.", at: 1002, trace: true, card: 4 }], cards: [card(4)] });
  expect(loadChat("p")!.history[2].card).toBe(4);
  sessionStorage.setItem(chatStorageKey("p"), JSON.stringify({ v: 1, history: [...history, { role: "assistant", content: "x", at: 3, trace: true, card: "4" }], refs: [], types: [] }));
  expect(loadChat("p")!.history[2].card).toBeUndefined();
});

test("a plan card keeps its state (the plan card checks it fully); a state of the wrong shape drops the card", () => {
  const plan = { summary: "P", rows: 0, steps: [{ kind: "create", proposal: { type: "Task", title: "A" } }] };
  const state = { selected: ["0"], outcomes: [["0", { status: "done", createdId: 3 }]], phase: "finished" };
  const chunks = [{ type: "plan-proposal" as const, planProposal: plan }];
  saveChat("p", { ...base, cards: [{ key: 1, at: 1000, chunks, plan: state as never, settled: { status: "applied", at: 5 } }] });
  expect(loadChat("p")?.cards?.[0].plan).toEqual(state);
  raw([{ key: 1, at: 1000, chunks, plan: { phase: "running" } }]);
  expect(loadChat("p")?.cards).toBeUndefined();
});

test("a question card keeps its answers; long ones are cut, malformed ones dropped — never the card", () => {
  const chunks = [{ type: "question-card" as const, questionCard: { questions: [{ title: "Which type?", kind: "single", options: [{ label: "A" }, { label: "B" }] }] } }];
  const settled = { status: "answered" as const, at: 5, answers: [{ q: "Which type?", a: "A" }] };
  saveChat("p", { ...base, cards: [{ key: 1, at: 1000, chunks, settled }] });
  expect(loadChat("p")?.cards?.[0].settled).toEqual(settled);
  // A long answer (four options and an own answer) is kept whole; malformed answers never drop the card.
  const long = "x".repeat(450);
  saveChat("p", { ...base, cards: [{ key: 1, at: 1000, chunks, settled: { ...settled, answers: [{ q: "Which type?", a: long }] } }] });
  expect(loadChat("p")?.cards?.[0].settled?.answers?.[0].a).toBe(long);
  raw([{ key: 1, at: 1000, chunks, settled: { ...settled, answers: [{ q: 5, a: "A" }] } }, { key: 2, at: 1000, chunks, settled: { status: "cancelled" } }]);
  const loaded = loadChat("p")?.cards;
  expect(loaded?.map((c) => c.key)).toEqual([1, 2]);
  expect(loaded?.[0].settled).toEqual({ status: "answered", at: 5 });
  raw([{ key: 1, at: 1000, chunks, settled: { ...settled, answers: [{ q: "Q", a: "y".repeat(5000) }] } }]);
  expect(loadChat("p")?.cards?.[0].settled?.answers?.[0].a).toHaveLength(600);
});
