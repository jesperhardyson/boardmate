import { test, expect, vi, afterEach } from "vitest";
import {
  loadChat,
  saveChat,
  clearChat,
  chatStorageKey,
  MAX_PERSISTED_CHARS,
  type PersistedChat,
} from "./chat-persistence";

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

const chat: PersistedChat = {
  history: [
    { role: "user", content: "hi", at: 1000 },
    { role: "assistant", content: "Hi! #7", at: 2000 },
  ],
  refs: [{ id: 7, title: "Title", type: "Bug", state: "New" }],
  types: [{ name: "Bug", color: "#cc293d", iconDataUri: null, states: { New: "#b2b2b2" } }],
};

test("the key is boardmate.chat.v1.<projectId>", () => {
  expect(chatStorageKey("p1")).toBe("boardmate.chat.v1.p1");
});

test("a saved chat is read back for the same project, not for another", () => {
  saveChat("p1", chat);
  expect(loadChat("p1")).toEqual(chat);
  expect(loadChat("p2")).toBeNull();
});

test("saved in sessionStorage, never in localStorage (dies with the tab)", () => {
  saveChat("p1", chat);
  expect(sessionStorage.getItem(chatStorageKey("p1"))).not.toBeNull();
  expect(localStorage.length).toBe(0);
});

test("clearChat removes the saved chat", () => {
  saveChat("p1", chat);
  clearChat("p1");
  expect(loadChat("p1")).toBeNull();
});

test("empty history isn't saved — any old chat is removed", () => {
  saveChat("p1", chat);
  saveChat("p1", { history: [], refs: chat.refs, types: chat.types });
  expect(sessionStorage.getItem(chatStorageKey("p1"))).toBeNull();
});

test("storage that throws (private mode, blocked) gives no persistence and no crash", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("SecurityError");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceededError");
  });
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
    throw new Error("SecurityError");
  });
  expect(() => saveChat("p1", chat)).not.toThrow();
  expect(loadChat("p1")).toBeNull();
  expect(() => clearChat("p1")).not.toThrow();
});

test("even accessing sessionStorage throwing gives no crash", () => {
  vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
    throw new Error("SecurityError");
  });
  expect(() => saveChat("p1", chat)).not.toThrow();
  expect(loadChat("p1")).toBeNull();
  expect(() => clearChat("p1")).not.toThrow();
});

test("corrupt JSON in storage is ignored", () => {
  sessionStorage.setItem(chatStorageKey("p1"), "{not json");
  expect(loadChat("p1")).toBeNull();
});

test("unknown version is ignored entirely", () => {
  sessionStorage.setItem(chatStorageKey("p1"), JSON.stringify({ v: 2, ...chat }));
  expect(loadChat("p1")).toBeNull();
});

test("wrong shape is ignored entirely — not just the broken part", () => {
  const bad: unknown[] = [
    null,
    [],
    { v: 1, history: "x", refs: [], types: [] },
    { v: 1, history: [{ role: "system", content: "x", at: 1 }], refs: [], types: [] },
    { v: 1, history: [{ role: "user", content: 5, at: 1 }], refs: [], types: [] },
    { v: 1, history: [{ role: "user", content: "x" }], refs: [], types: [] },
    { v: 1, history: [{ role: "user", content: "x", at: "yesterday" }], refs: [], types: [] },
    { v: 1, history: chat.history, refs: [{ id: "7", title: "t", type: "Bug", state: "New" }], types: [] },
    { v: 1, history: chat.history, refs: [{ id: 7, title: "<b>", type: "Bug" }], types: [] },
    { v: 1, history: chat.history, refs: [], types: [{ name: "Bug", color: 5, iconDataUri: null, states: {} }] },
    { v: 1, history: chat.history, refs: [], types: [{ name: "Bug", color: null, iconDataUri: null, states: { New: 1 } }] },
    { v: 1, history: chat.history, refs: [], types: [{ name: "Bug", color: null, iconDataUri: null, states: null }] },
  ];
  for (const b of bad) {
    sessionStorage.setItem(chatStorageKey("p1"), JSON.stringify(b));
    expect(loadChat("p1"), JSON.stringify(b)).toBeNull();
  }
});

test("unknown extra fields in stored data don't come out", () => {
  sessionStorage.setItem(
    chatStorageKey("p1"),
    JSON.stringify({
      v: 1,
      history: [{ role: "user", content: "hi", at: 1, html: "<script>" }],
      refs: [{ id: 7, title: "T", type: "Bug", state: "New", evil: true }],
      types: [{ name: "Bug", color: null, iconDataUri: null, states: {}, extra: 1 }],
      proposals: [{ workItemId: 7, field: "System.Title", newValue: "x" }],
    }),
  );
  expect(loadChat("p1")).toEqual({
    history: [{ role: "user", content: "hi", at: 1 }],
    refs: [{ id: 7, title: "T", type: "Bug", state: "New" }],
    types: [{ name: "Bug", color: null, iconDataUri: null, states: {} }],
  });
});

test("proposals (propose_field_update) are never saved, even if passed in", () => {
  const withProposals = { ...chat, proposals: [{ workItemId: 7, field: "System.Title", newValue: "x" }] };
  saveChat("p1", withProposals as PersistedChat);
  expect(sessionStorage.getItem(chatStorageKey("p1"))).not.toContain("proposals");
  expect(sessionStorage.getItem(chatStorageKey("p1"))).not.toContain("System.Title");
});

test("too large history: the oldest turns are dropped until it fits under 200 KB", () => {
  expect(MAX_PERSISTED_CHARS).toBe(200 * 1024);
  const big = "x".repeat(30 * 1024);
  const history = Array.from({ length: 10 }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: `${i}:${big}`,
    at: i,
  }));
  saveChat("p1", { history, refs: [], types: [] });
  const raw = sessionStorage.getItem(chatStorageKey("p1"))!;
  expect(raw.length).toBeLessThanOrEqual(MAX_PERSISTED_CHARS);
  const loaded = loadChat("p1")!;
  // The latest turns are kept, in order; the oldest are gone.
  expect(loaded.history.length).toBeGreaterThan(0);
  expect(loaded.history.length).toBeLessThan(10);
  expect(loaded.history.at(-1)!.at).toBe(9);
  const ats = loaded.history.map((h) => h.at);
  expect(ats).toEqual([...ats].sort((a, b) => a - b));
  expect(ats[0]).toBe(10 - loaded.history.length);
});

test("a single turn larger than the cap isn't saved at all (no crash)", () => {
  saveChat("p1", chat);
  const huge = "y".repeat(MAX_PERSISTED_CHARS + 10);
  saveChat("p1", { history: [{ role: "user", content: huge, at: 1 }], refs: [], types: [] });
  // No old chat remains pretending to be the current one.
  expect(loadChat("p1")).toBeNull();
});

test("empty project ID gives no persistence", () => {
  saveChat("", chat);
  expect(sessionStorage.length).toBe(0);
  expect(loadChat("")).toBeNull();
});

// The cap applies to refs/types too.

const icon = (n: number) => `data:image/svg+xml;base64,${"A".repeat(n)}`;

test("when capping, refs and types no remaining turn references are dropped", () => {
  const big = "x".repeat(80 * 1024);
  saveChat("p1", {
    history: [
      { role: "user", content: `old #1 ${big}`, at: 1 },
      { role: "assistant", content: `old ${big}`, at: 2 },
      { role: "user", content: `new #2 ${big}`, at: 3 },
      { role: "assistant", content: "see #3", at: 4 },
    ],
    refs: [
      { id: 1, title: "One", type: "Bug", state: "New" },
      { id: 2, title: "Two", type: "Task", state: "New" },
      { id: 3, title: "Three", type: "Task", state: "New" },
      { id: 4, title: "Four", type: "Epic", state: "New" },
    ],
    types: [
      { name: "Bug", color: null, iconDataUri: null, states: {} },
      { name: "Task", color: null, iconDataUri: null, states: {} },
      { name: "Epic", color: null, iconDataUri: null, states: {} },
    ],
  });
  const loaded = loadChat("p1")!;
  expect(loaded.history.map((h) => h.at)).toEqual([2, 3, 4]);
  expect(loaded.refs.map((r) => r.id)).toEqual([2, 3]);
  expect(loaded.types.map((t) => t.name)).toEqual(["Task"]);
});

test("unused refs/types are dropped first — then the whole history can fit", () => {
  const types = Array.from({ length: 30 }, (_, i) => ({
    name: `Type${i}`,
    color: null,
    iconDataUri: icon(8 * 1024),
    states: {},
  }));
  saveChat("p1", {
    history: [{ role: "user", content: "see #5", at: 1 }],
    refs: [{ id: 5, title: "Five", type: "Type0", state: "New" }],
    types,
  });
  const loaded = loadChat("p1")!;
  expect(loaded.history).toHaveLength(1);
  expect(loaded.types.map((t) => t.name)).toEqual(["Type0"]);
  expect(loaded.types[0]!.iconDataUri).toBe(icon(8 * 1024));
});

test("if it still doesn't fit, the icons are dropped before any history", () => {
  const n = 30;
  const refs = Array.from({ length: n }, (_, i) => ({ id: i + 1, title: `T${i}`, type: `Type${i}`, state: "New" }));
  const types = refs.map((r) => ({ name: r.type, color: "#cc293d", iconDataUri: icon(8 * 1024), states: {} }));
  const content = refs.map((r) => `#${r.id}`).join(" ");
  saveChat("p1", { history: [{ role: "user", content, at: 1 }, { role: "assistant", content: "ok", at: 2 }], refs, types });
  const raw = sessionStorage.getItem(chatStorageKey("p1"))!;
  expect(raw.length).toBeLessThanOrEqual(MAX_PERSISTED_CHARS);
  const loaded = loadChat("p1")!;
  expect(loaded.history).toHaveLength(2);
  expect(loaded.types).toHaveLength(n);
  expect(loaded.types.every((t) => t.iconDataUri === null && t.color === "#cc293d")).toBe(true);
});

test("the interrupted flag is saved and read back; an invalid flag ignores the chat", () => {
  saveChat("p1", { history: [{ role: "user", content: "hi", at: 1, interrupted: true }], refs: [], types: [] });
  expect(loadChat("p1")!.history).toEqual([{ role: "user", content: "hi", at: 1, interrupted: true }]);
  sessionStorage.setItem(
    chatStorageKey("p1"),
    JSON.stringify({ v: 1, history: [{ role: "user", content: "x", at: 1, interrupted: "yes" }], refs: [], types: [] }),
  );
  expect(loadChat("p1")).toBeNull();
});

// --- Links to iterations and areas ---

const withPaths: PersistedChat = {
  ...chat,
  history: [...chat.history, { role: "assistant", content: "The sprint Tailspin\\Iteration 1.", at: 3000 }],
  paths: [{ kind: "iteration", path: "Tailspin\\Iteration 1" }],
  defaultTeam: "Tailspin Team",
};

function storeRaw(over: Record<string, unknown>) {
  saveChat("p1", withPaths);
  const raw = JSON.parse(sessionStorage.getItem(chatStorageKey("p1"))!) as Record<string, unknown>;
  sessionStorage.setItem(chatStorageKey("p1"), JSON.stringify({ ...raw, ...over }));
}

test("paths and default team are saved and read back", () => {
  saveChat("p1", withPaths);
  expect(loadChat("p1")).toEqual(withPaths);
});

test("an older saved chat without paths is still read", () => {
  storeRaw({ paths: undefined, defaultTeam: undefined });
  const loaded = loadChat("p1");
  expect(loaded?.history).toHaveLength(3);
  expect(loaded?.paths ?? []).toEqual([]);
});

test("invalid paths on read → the whole chat is ignored", () => {
  for (const paths of [
    [{ kind: "sprint", path: "P" }],
    [{ kind: "area", path: 5 }],
    [{ kind: "area", path: "x".repeat(401) }],
    Array.from({ length: 201 }, (_, i) => ({ kind: "area", path: `P\\${i}` })),
    "P",
  ]) {
    storeRaw({ paths });
    expect(loadChat("p1")).toBeNull();
  }
  storeRaw({ defaultTeam: 5 });
  expect(loadChat("p1")).toBeNull();
});

test("only known fields in the paths are saved", () => {
  saveChat("p1", { ...withPaths, paths: [{ kind: "area", path: "P", extra: "x" } as never] });
  const raw = sessionStorage.getItem(chatStorageKey("p1"))!;
  expect(raw).not.toContain("extra");
});

test("over 200 paths: only those some turn mentions are saved (the others are never linked anyway)", () => {
  const many = Array.from({ length: 250 }, (_, i) => ({ kind: "area" as const, path: `P\\Area${i}` }));
  saveChat("p1", { ...withPaths, paths: [...withPaths.paths!, ...many] });
  expect(loadChat("p1")!.paths).toEqual(withPaths.paths);
});

test("over the size cap, unmentioned paths are dropped first, mentioned ones kept", () => {
  const filler = Array.from({ length: 150 }, (_, i) => ({ kind: "area" as const, path: `P\\${"x".repeat(390)}${i}` }));
  const big: PersistedChat = {
    ...withPaths,
    history: [...withPaths.history, { role: "user", content: "y".repeat(MAX_PERSISTED_CHARS - 2000), at: 4000 }],
    paths: [...withPaths.paths!, ...filler],
  };
  saveChat("p1", big);
  const loaded = loadChat("p1")!;
  expect(loaded.history).toHaveLength(4);
  expect(loaded.paths).toEqual(withPaths.paths);
});

test("a too long default team isn't saved, but the chat is", () => {
  saveChat("p1", { ...withPaths, defaultTeam: "t".repeat(257) });
  const loaded = loadChat("p1");
  expect(loaded?.history).toHaveLength(3);
  expect(loaded?.defaultTeam).toBeUndefined();
});

// --- Sources ---

const learnSrc = { key: "s0000000a", kind: "msdocs" as const, title: "About sprints", url: "https://learn.microsoft.com/x" };
const wikiSrc = { key: "s0000000b", kind: "wiki" as const, title: "Routine", url: "https://dev.azure.com/org/p/_wiki/1" };
const withSources: PersistedChat = {
  ...chat,
  history: [...chat.history, { role: "assistant", content: `See [source:${learnSrc.key}] and [source:${wikiSrc.key}]`, at: 3000 }],
  sources: [learnSrc, wikiSrc],
};

test("sources are saved and read back", () => {
  saveChat("p1", withSources);
  expect(loadChat("p1")).toEqual(withSources);
});

test("only sources some turn mentions are saved, and only known fields", () => {
  const unused = { key: "s0000000c", kind: "repo" as const, title: "README.md", url: "https://dev.azure.com/org/p/_git/r" };
  saveChat("p1", { ...withSources, sources: [{ ...learnSrc, extra: "x" } as never, wikiSrc, unused] });
  const raw = sessionStorage.getItem(chatStorageKey("p1"))!;
  expect(raw).not.toContain("extra");
  expect(loadChat("p1")!.sources).toEqual([learnSrc, wikiSrc]);
});

test("a source's detail (heading or path) is saved, and a marker in another case or with a space keeps its source", () => {
  const detailed = { ...learnSrc, detail: "Plan a sprint" };
  const repoSrc = { key: "s0000000c", kind: "repo" as const, title: "README.md", url: "https://dev.azure.com/org/p/_git/r", detail: "/docs/README.md" };
  const mixed: PersistedChat = {
    ...chat,
    history: [...chat.history, { role: "assistant", content: `See [Source: ${learnSrc.key}] and [SOURCE:${repoSrc.key.toUpperCase()}]`, at: 3000 }],
    sources: [detailed, repoSrc],
  };
  saveChat("p1", mixed);
  expect(loadChat("p1")!.sources).toEqual([detailed, repoSrc]);
});

test("a chat without sources is saved without a sources field (older chats read as before)", () => {
  saveChat("p1", chat);
  expect(sessionStorage.getItem(chatStorageKey("p1"))).not.toContain("sources");
  expect(loadChat("p1")!.sources).toBeUndefined();
});

test("invalid sources on read → the whole chat is ignored", () => {
  saveChat("p1", withSources);
  const base = JSON.parse(sessionStorage.getItem(chatStorageKey("p1"))!);
  for (const sources of [
    [{ ...learnSrc, kind: "web" }],
    [{ ...learnSrc, key: "a b" }],
    [{ ...learnSrc, title: 5 }],
    [{ ...learnSrc, url: null }],
    "x",
  ]) {
    sessionStorage.setItem(chatStorageKey("p1"), JSON.stringify({ ...base, sources }));
    expect(loadChat("p1"), JSON.stringify(sources)).toBeNull();
  }
});

// --- Work item cards ---

const card = (id: number) => ({ id, title: `T${id}`, type: "Task", state: "New", tags: [], missing: [] });

test("items are saved and read back, only cards some turn shows", () => {
  const withCards: PersistedChat = {
    ...chat,
    history: [...chat.history, { role: "assistant", content: "[item:7]\nMissing AC.", at: 3000 }],
    items: [card(7), card(8)],
  };
  saveChat("p1", withCards);
  expect(loadChat("p1")?.items).toEqual([card(7)]);
});

test("a corrupt card is dropped without losing the chat; more than 50 → the latest 50", () => {
  const key = chatStorageKey("p1");
  saveChat("p1", chat);
  const raw = JSON.parse(sessionStorage.getItem(key)!);
  raw.items = [card(7), "junk", { id: "x" }, { id: 9, title: "x".repeat(10_000) }];
  sessionStorage.setItem(key, JSON.stringify(raw));
  const loaded = loadChat("p1");
  expect(loaded?.history).toEqual(chat.history);
  expect(loaded?.items).toEqual([card(7)]);

  const many = Array.from({ length: 60 }, (_, i) => card(i + 1));
  const history = many.map((c, i) => ({ role: "assistant" as const, content: `[item:${c.id}]`, at: i }));
  saveChat("p1", { ...chat, history, items: many });
  expect(loadChat("p1")?.items?.map((c) => (c as { id: number }).id)).toEqual(many.slice(-50).map((c) => c.id));
});

test("too large chat: work item cards are dropped before the history", () => {
  const big = (id: number) => ({ ...card(id), title: "x".repeat(200), description: "y".repeat(600) });
  const items = Array.from({ length: 50 }, (_, i) => big(i + 1));
  // History that fits alone but not together with the cards.
  const history = [
    ...items.map((c, i) => ({ role: "assistant" as const, content: `[item:${c.id}]`, at: i })),
    { role: "user" as const, content: "z".repeat(MAX_PERSISTED_CHARS - 20_000), at: 999 },
  ];
  saveChat("p1", { ...chat, history, items });
  const loaded = loadChat("p1");
  expect(loaded?.history).toHaveLength(history.length);
  expect(loaded?.items).toBeUndefined();
});

const codeCard = { kind: "code-file", key: "kabc123", file: { repo: "r", branch: "main", path: "/a.cs", url: "https://x", from: 1, to: 1, total: 1, lines: [], truncated: false } };

test("chat-persistence: code cards are saved with the question turn's at and read back; invalid ones dropped; cards without a turn aren't saved", () => {
  saveChat("p1", { ...chat, codeCards: [{ at: 1000, card: codeCard }, { at: 999, card: { ...codeCard, key: "kxxxxxx" } }] });
  expect(loadChat("p1")!.codeCards).toEqual([{ at: 1000, card: codeCard }]);
  const raw = JSON.parse(sessionStorage.getItem(chatStorageKey("p1"))!);
  raw.codeCards.push({ at: 1000, card: { key: "invalid" } }, { at: "x", card: codeCard });
  sessionStorage.setItem(chatStorageKey("p1"), JSON.stringify(raw));
  expect(loadChat("p1")!.codeCards).toEqual([{ at: 1000, card: codeCard }]);
});

test("chat-persistence: a list card (wi-list) is saved only if some response placed its marker", () => {
  const list = (key: string) => ({ kind: "wi-list", key, total: 1, items: [{ id: 3, title: "T", type: "Bug", state: "New" }] });
  const history = [chat.history[0], { ...chat.history[1], content: "[card:kaaaaaa]\nAn insight." }];
  const at = chat.history[0].at;
  saveChat("p1", { ...chat, history, codeCards: [{ at, card: list("kaaaaaa") }, { at, card: list("kbbbbbb") }, { at, card: { ...codeCard } }] });
  expect(loadChat("p1")!.codeCards).toEqual([{ at, card: list("kaaaaaa") }, { at, card: codeCard }]);
});

test("chat-persistence: code cards are dropped first when storage is too large, before work item cards", () => {
  const big = { ...codeCard, file: { ...codeCard.file, lines: Array.from({ length: 400 }, (_, i) => ({ n: i + 1, text: "x".repeat(140) })) } };
  const many = Array.from({ length: 30 }, (_, i) => ({ at: 1000, card: { ...big, key: `k${String(i).padStart(6, "0")}` } }));
  const item = { id: 7, title: "T", type: "Bug", state: "New", tags: [], missing: [] };
  saveChat("p1", { ...chat, history: [chat.history[0], { ...chat.history[1], content: "[item:7]" }], codeCards: many, items: [item] });
  const loaded = loadChat("p1")!;
  expect(loaded.codeCards).toBeUndefined();
  expect(loaded.items).toEqual([item]);
});

test("the response's first tool (tool, for test questions) is saved on the question turn; an invalid one is dropped", () => {
  const withTools: PersistedChat = {
    ...chat,
    history: [
      { role: "user", content: "hi", at: 1000, tool: "get_work_item" },
      { role: "assistant", content: "Hi! #7", at: 2000 },
      { role: "user", content: "thanks", at: 3000, tool: null },
    ],
  };
  saveChat("p1", withTools);
  expect(loadChat("p1")?.history).toEqual(withTools.history);
  const raw = JSON.parse(sessionStorage.getItem(chatStorageKey("p1"))!);
  raw.history[0].tool = "<script>";
  sessionStorage.setItem(chatStorageKey("p1"), JSON.stringify(raw));
  expect(loadChat("p1")?.history[0]).toEqual({ role: "user", content: "hi", at: 1000 });
});

test("reply suggestions are saved and read back; wrong shape (more than 3, too long, non-strings) is dropped", () => {
  saveChat("p1", { ...chat, replySuggestions: ["Show more", "Who owns #7?"] });
  expect(loadChat("p1")!.replySuggestions).toEqual(["Show more", "Who owns #7?"]);
  const raw = JSON.parse(sessionStorage.getItem(chatStorageKey("p1"))!);
  for (const bad of [["a", "b", "c", "d"], ["x".repeat(101)], [7], "Show more", {}]) {
    sessionStorage.setItem(chatStorageKey("p1"), JSON.stringify({ ...raw, replySuggestions: bad }));
    expect(loadChat("p1")!.replySuggestions).toBeUndefined();
  }
  saveChat("p1", { ...chat, replySuggestions: ["a", "b", "c", "d"] });
  expect(JSON.parse(sessionStorage.getItem(chatStorageKey("p1"))!).replySuggestions).toBeUndefined();
});

test("invalid reply suggestions are dropped without losing the chat; an empty list isn't saved", () => {
  saveChat("p1", { ...chat, replySuggestions: [] });
  expect(JSON.parse(sessionStorage.getItem(chatStorageKey("p1"))!).replySuggestions).toBeUndefined();
  const raw = JSON.parse(sessionStorage.getItem(chatStorageKey("p1"))!);
  raw.replySuggestions = "Show more";
  sessionStorage.setItem(chatStorageKey("p1"), JSON.stringify(raw));
  const loaded = loadChat("p1")!;
  expect(loaded.history).toEqual(chat.history);
  expect(loaded.replySuggestions).toBeUndefined();
});
