import { markedSourceKeys } from "./source-marker";
import { isPathRef, MAX_PATH_REFS, type ChatTurn, type PathRef, type SourceRef, type WorkItemRef, type WorkItemTypeAppearance } from "@boardmate/shared";
import { isCodeCardShape, isItemShape, isRecord, parseSource } from "./chunk-shapes";
import { countQuestions, isToolName, saveQuestion } from "./test-questions";

export { isCodeCardShape, isItemShape, parseSource } from "./chunk-shapes";

/**
 * The chat survives navigation in ADO: the hub's iframe is unloaded when the user
 * goes to another ADO page, so the history is saved per project in
 * `sessionStorage` (NEVER `localStorage` — the chat contains work item data and
 * should die with the tab). All access is in try/catch: private mode or
 * blocked storage just means no persistence, never a crash.
 *
 * Exception: test questions the user saves THEMSELVES with "Save as test question" live in `localStorage`
 * (test-questions.ts, decision 2026-10-21) so they can be collected over time. Only that question (and, capped,
 * the previous question and answer) is saved there, never the rest of the chat.
 *
 * History (with timestamps), refs, type appearances, known paths (iteration/area),
 * sources, the default team, work item cards, the conversation's proposal cards with their status (phase D, `cards`)
 * and reply suggestions are saved. Everything is validated on read: unknown version or wrong shape → ignore everything;
 * a broken card is dropped. A restored card is never applied again: an undecided one shows as expired.
 * The appearance's color/icon is validated again at render time too (WorkItemChip).
 */

/** A step's outcome in a plan (same shape as plan-runner). */
export interface PersistedStepOutcome {
  status: "pending" | "running" | "done" | "failed" | "skipped" | "maybe-created" | "not-run";
  error?: string;
  createdId?: number;
  createdPath?: string;
}

/** A plan's state (the plan card saves it continuously while it runs). */
export interface PersistedPlanState {
  selected: string[];
  outcomes: [string, PersistedStepOutcome][];
  phase: "review" | "running" | "finished" | "rejected";
  /** Edited titles per step index. */
  titles?: [number, string][];
  /** The trace turn for an interrupted run is already written (after reload). */
  interrupted?: true;
}

/** A card's final status (phase D). "Replaced" is never stored: it follows from a newer card for the same target. */
export type CardStatus = "applied" | "partial" | "discarded" | "uncertain" | "expired" | "answered" | "chat" | "cancelled";

/** What a decided card shows instead of its buttons: the status, when (ms) and what was created or changed. */
export interface Settled {
  status: CardStatus;
  at?: number;
  ids?: number[];
  paths?: PathRef[];
  /** A question card's answers as shown: each question and its answer. */
  answers?: { q: string; a: string }[];
}

/** A card in the conversation (ChatPanel's state): the chunk(s) as they came, anchored to the question they answer. */
export interface CardEntry {
  key: number;
  /** The question turn's time: the card shows under that answer. */
  at: number;
  /** The response number: create proposals in the same response share one card. */
  reply: number;
  /** Unchecked (the lazy cards check them); a create card collects the response's create proposals. */
  chunks: PendingChunk[];
  /** A write has started (the card is no longer an untouched suggestion). */
  touched?: true;
  /** A write is in progress. */
  busy?: boolean;
  /** Field and node cards: the write's state (FieldProposalStatus / NodeProposalStatus), held here as before. */
  status?: string;
  error?: string | null;
  created?: { path: string; teamError?: string };
  /** Node: the POST has been sent (Discard no longer applies). */
  sent?: boolean;
  plan?: PersistedPlanState;
  settled?: Settled;
  /** The lazy check rejected it: never shown, waited for or saved. */
  invalid?: true;
  /** A live plan or partly created batch keeps its own card (per-row status, Try again) instead of the locked copy. */
  keep?: true;
  /** Read back from storage: a locked copy, never applied again (undecided → "expired"). */
  restored?: true;
  /** An older card saved as a summary only (type and status). */
  summary?: true;
}

/** A turn with a timestamp (ms). `at` stays in the chat and is never sent to the engine. */
export interface TimedTurn extends ChatTurn {
  at: number;
  /** True if the response was interrupted by the iframe unloading mid-stream. */
  interrupted?: true;
  /** On a question: the response's first tool (turn-tools), null = no tool. Missing = the response didn't finish,
   * so the question can't be saved as a test question. Never sent to the engine. */
  tool?: string | null;
  /** An outcome line the client wrote after an approved change (addTrace): shown as a compact line, not as an
   * answer. Sent to the engine like any assistant turn (without the flag). */
  trace?: true;
  /** The trace turn's card (CardEntry.key): the line is hidden while the card shows the outcome. */
  card?: number;
}

export interface PersistedChat {
  history: TimedTurn[];
  refs: WorkItemRef[];
  types: WorkItemTypeAppearance[];
  /** Known iteration/area paths (missing in chats saved before the links). */
  paths?: PathRef[];
  /** The project's default team for the sprint links, if known. */
  defaultTeam?: string;
  /** Known sources (the sources chunk); missing in chats without sources. */
  sources?: SourceRef[];
  /** Work item cards (the item chunk). Only the shape here; the work item card (lazy chunk) checks
   * them fully with checkWorkItemCard before anything is shown. */
  items?: unknown[];
  /** Code cards (the code-card chunk) with the question turn's time (`at`): the cards come before the response's text,
   * so the question is the anchor. A card without a marker is shown after the response to that question.
   * Only the shape here; the card's lazy chunk checks the rest. */
  codeCards?: { at: number; card: unknown }[];
  /** The conversation's proposal cards with their status (phase D). Only the shape here; the lazy cards check every
   * payload again with the shared check functions (checkCreateProposal and the others) before anything is shown. */
  cards?: PersistedCard[];
  /** The reply suggestions under the latest response (the reply-suggestions chunk). Only the shape here (at most 3 strings,
   * at most 100 characters); the lazy suggestion row cleans them fully (cleanReplySuggestions) before anything is shown. */
  replySuggestions?: string[];
}

/** The proposal chunks' types and the payload's field. */
const PENDING_PAYLOAD = {
  proposal: "proposal",
  "field-append": "proposal",
  "field-tags": "proposal",
  "create-proposal": "createProposal",
  "move-proposal": "moveProposal",
  "link-proposal": "linkProposal",
  "node-proposal": "nodeProposal",
  "field-proposal-v2": "customFieldProposal",
  "plan-proposal": "planProposal",
  "comment-proposal": "commentProposal",
  "artifact-link-proposal": "artifactLinkProposal",
  "test-cases-proposal": "testCasesProposal",
  "test-suite-proposal": "testSuiteProposal",
  "wiki-page-proposal": "wikiPageProposal",
  "analytics-chart": "chart",
  "question-card": "questionCard",
} as const;
export type PendingChunk = { type: keyof typeof PENDING_PAYLOAD } & Record<string, unknown>;
/** At most this many chunks in one card (a create card collects its answer's suggestions), and this large a card may be. */
const MAX_CARD_CHUNKS = 25;
const MAX_CARD_CHARS = 40_000;
/** The newest cards saved whole; older ones (and any over the size cap) as a summary: type and status. */
export const MAX_SAVED_CARDS = 30;
const MAX_SUMMARIES = 100;

/** A proposal chunk: known type, the payload is an object, reasonable size. Only type and payload are kept. */
export function parsePending(x: unknown): PendingChunk | null {
  if (!isRecord(x) || typeof x.type !== "string" || !Object.hasOwn(PENDING_PAYLOAD, x.type)) return null;
  const type = x.type as keyof typeof PENDING_PAYLOAD;
  const field = PENDING_PAYLOAD[type];
  const payload = x[field];
  if (typeof payload !== "object" || payload === null) return null;
  const chunk = { type, [field]: payload } as PendingChunk;
  return JSON.stringify(chunk).length <= MAX_CARD_CHARS ? chunk : null;
}

/** A card as saved: the chunks (none for a summary, which has `kind`) and what the card needs to show its status. */
export interface PersistedCard {
  key: number;
  at: number;
  chunks: PendingChunk[];
  /** A summary's chunk type. */
  kind?: string;
  settled?: Settled;
  /** Field and node cards: the write's state. */
  status?: string;
  created?: { path: string; teamError?: string };
  plan?: PersistedPlanState;
  /** A write had started: restored without a final status, it may have gone through. */
  touched?: true;
}

/** A question's answer as shown (four option labels and an own answer fit). */
const MAX_ANSWER = 600;
const STATUSES = ["applied", "partial", "discarded", "uncertain", "expired", "answered", "chat", "cancelled"];
const WRITE_STATES = ["idle", "applying", "applied", "rejected", "uncertain", "creating", "created"];
const isText = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max;
const isId = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) > 0;

function parseSettled(x: unknown): Settled | null {
  if (!isRecord(x) || !STATUSES.includes(x.status as string)) return null;
  const { at, ids, paths, answers } = x;
  // A question card's answers: cut to size; malformed ones are dropped, never the card.
  const okAnswers = Array.isArray(answers) && answers.length <= 3 && answers.every((a) => isRecord(a) && typeof a.q === "string" && typeof a.a === "string");
  if (at !== undefined && !(typeof at === "number" && Number.isFinite(at))) return null;
  if (ids !== undefined && !(Array.isArray(ids) && ids.length <= 50 && ids.every(isId))) return null;
  if (paths !== undefined && !(Array.isArray(paths) && paths.length <= 10 && paths.every(isPathRef))) return null;
  return {
    status: x.status as CardStatus,
    ...(at !== undefined && { at }),
    ...(ids !== undefined && { ids }),
    ...(paths !== undefined && { paths: (paths as PathRef[]).map(({ kind, path }) => ({ kind, path })) }),
    ...(okAnswers && { answers: (answers as { q: string; a: string }[]).map(({ q, a }) => ({ q: q.slice(0, 120), a: a.slice(0, MAX_ANSWER) })) }),
  } as Settled;
}

/** A card from storage with only known fields; anything malformed → null (the card is dropped). */
export function parseCard(x: unknown): PersistedCard | null {
  if (!isRecord(x) || !isKey(x.key) || typeof x.at !== "number" || !Number.isFinite(x.at) || !Array.isArray(x.chunks)) return null;
  const card: PersistedCard = { key: x.key, at: x.at, chunks: [] };
  if (x.chunks.length === 0) {
    // A summary: its type only.
    if (typeof x.kind !== "string" || !Object.hasOwn(PENDING_PAYLOAD, x.kind)) return null;
    card.kind = x.kind;
  } else {
    if (x.chunks.length > MAX_CARD_CHUNKS) return null;
    for (const c of x.chunks) {
      const chunk = parsePending(c);
      if (!chunk) return null;
      card.chunks.push(chunk);
    }
  }
  if (x.settled !== undefined) {
    const settled = parseSettled(x.settled);
    if (!settled) return null;
    card.settled = settled;
  }
  if (x.status !== undefined) {
    if (!WRITE_STATES.includes(x.status as string)) return null;
    card.status = x.status as string;
  }
  if (x.created !== undefined) {
    const c = x.created;
    if (!isRecord(c) || !isText(c.path, 4000) || !(c.teamError === undefined || isText(c.teamError, 500))) return null;
    card.created = { path: c.path, ...(c.teamError !== undefined && { teamError: c.teamError as string }) };
  }
  if (x.plan !== undefined) {
    // Only the shape here: the plan card checks the state fully (plan-state.ts) before anything is shown.
    if (!isRecord(x.plan) || !Array.isArray(x.plan.outcomes) || !Array.isArray(x.plan.selected)) return null;
    card.plan = x.plan as unknown as PersistedPlanState;
  }
  if (x.touched === true) card.touched = true;
  return JSON.stringify(card).length <= MAX_CARD_CHARS ? card : null;
}

/** The cards to save: the newest MAX_SAVED_CARDS whole, older ones (and the first `summarize` more) as summaries. */
function savedCards(cards: readonly PersistedCard[], summarize = 0): PersistedCard[] {
  const list = cards.slice(-(MAX_SAVED_CARDS + MAX_SUMMARIES));
  const whole = Math.max(0, list.length - MAX_SAVED_CARDS) + summarize;
  return list.flatMap((c, i) => {
    const p = parseCard(c);
    if (!p) return [];
    return [i < whole || p.chunks.length === 0 ? { key: p.key, at: p.at, chunks: [], kind: p.kind ?? p.chunks[0].type, ...(p.settled && { settled: p.settled }) } : p];
  });
}

/** At most this many work item cards are saved, and this large one may be (serialized). */
export const MAX_SAVED_ITEMS = 50;
/** At most this many code cards are saved. */
export const MAX_SAVED_CODE_CARDS = 30;

const parseCodeCard = (x: unknown): { at: number; card: unknown } | null =>
  isRecord(x) && typeof x.at === "number" && Number.isFinite(x.at) && isCodeCardShape(x.card) ? { at: x.at, card: x.card } : null;

/** The reply suggestions' shape: 1–3 strings of at most 100 characters; otherwise none. */
const parseReplySuggestions = (x: unknown): string[] | undefined =>
  Array.isArray(x) && x.length > 0 && x.length <= 3 && x.every((s) => typeof s === "string" && s.length <= 100) ? (x as string[]) : undefined;

const VERSION = 1;
/** Longest team name accepted on read. */
const MAX_TEAM_LENGTH = 256;
/** Size cap for the serialized chat (characters). */
export const MAX_PERSISTED_CHARS = 200 * 1024;

export function chatStorageKey(projectId: string): string {
  return `boardmate.chat.v${VERSION}.${projectId}`;
}

/** Even accessing `window.sessionStorage` can throw (SecurityError). */
function storage(): Storage | null {
  try {
    return window.sessionStorage ?? null;
  } catch {
    return null;
  }
}


/** The turn with only known fields; an invalid `tool` is dropped (the turn is kept). */
function cleanTurn({ role, content, at, interrupted, tool, trace, card }: TimedTurn): TimedTurn {
  const turn: TimedTurn = interrupted ? { role, content, at, interrupted: true } : { role, content, at };
  if (tool === null || isToolName(tool)) turn.tool = tool;
  if (trace === true && role === "assistant") {
    turn.trace = true;
    if (isKey(card)) turn.card = card;
  }
  return turn;
}

/** A card key: a non-negative safe integer. */
const isKey = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;

function parseTurn(x: unknown): TimedTurn | null {
  if (!isRecord(x)) return null;
  const { role, content, at, interrupted } = x;
  if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  if (interrupted !== undefined && typeof interrupted !== "boolean") return null;
  return cleanTurn(x as unknown as TimedTurn);
}

function parseRef(x: unknown): WorkItemRef | null {
  if (!isRecord(x)) return null;
  const { id, title, type, state } = x;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return null;
  if (typeof title !== "string" || typeof type !== "string" || typeof state !== "string") return null;
  return { id, title, type, state };
}


function isStringOrNull(x: unknown): x is string | null {
  return x === null || typeof x === "string";
}

function parseType(x: unknown): WorkItemTypeAppearance | null {
  if (!isRecord(x)) return null;
  const { name, color, iconDataUri, states } = x;
  if (typeof name !== "string" || !isStringOrNull(color) || !isStringOrNull(iconDataUri)) return null;
  if (!isRecord(states)) return null;
  const outStates: Record<string, string> = {};
  for (const [k, v] of Object.entries(states)) {
    if (typeof v !== "string") return null;
    outStates[k] = v;
  }
  return { name, color, iconDataUri, states: outStates };
}

/** All elements valid → a new list with only known fields; otherwise null. */
function parseAll<T>(x: unknown, parse: (e: unknown) => T | null): T[] | null {
  if (!Array.isArray(x)) return null;
  const out: T[] = [];
  for (const e of x) {
    const p = parse(e);
    if (p === null) return null;
    out.push(p);
  }
  return out;
}

export function loadChat(projectId: string): PersistedChat | null {
  if (!projectId) return null;
  let raw: string | null;
  try {
    raw = storage()?.getItem(chatStorageKey(projectId)) ?? null;
  } catch {
    return null;
  }
  if (raw === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.v !== VERSION) return null;
  const history = parseAll(data.history, parseTurn);
  const refs = parseAll(data.refs, parseRef);
  const types = parseAll(data.types, parseType);
  if (!history || !refs || !types) return null;
  const chat: PersistedChat = { history, refs, types };
  if (data.paths !== undefined) {
    const paths = parseAll(data.paths, (x) => (isPathRef(x) ? { kind: x.kind, path: x.path } : null));
    if (!paths || paths.length > MAX_PATH_REFS) return null;
    if (paths.length > 0) chat.paths = paths;
  }
  if (data.sources !== undefined) {
    const sources = parseAll(data.sources, parseSource);
    if (!sources || sources.length > MAX_PATH_REFS) return null;
    chat.sources = sources;
  }
  if (Array.isArray(data.items)) {
    // A broken card is dropped; the rest of the chat doesn't depend on the cards.
    const items = data.items.filter(isItemShape).slice(-MAX_SAVED_ITEMS);
    if (items.length > 0) chat.items = items;
  }
  if (Array.isArray(data.codeCards)) {
    // A broken card is dropped; the rest of the chat doesn't depend on the cards.
    const cards = data.codeCards.map(parseCodeCard).filter((c) => c !== null).slice(-MAX_SAVED_CODE_CARDS);
    if (cards.length > 0) chat.codeCards = cards;
  }
  if (Array.isArray(data.cards)) {
    // A broken card is dropped (and a key seen before); the rest of the chat doesn't depend on the cards.
    const seen = new Set<number>();
    const cards = data.cards.slice(-(MAX_SAVED_CARDS + MAX_SUMMARIES)).flatMap((x) => {
      const c = parseCard(x);
      if (!c || seen.has(c.key)) return [];
      seen.add(c.key);
      return [c];
    });
    if (cards.length > 0) chat.cards = cards;
  }
  // Broken suggestions are dropped; the rest of the chat doesn't depend on them.
  const replySuggestions = parseReplySuggestions(data.replySuggestions);
  if (replySuggestions) chat.replySuggestions = replySuggestions;
  if (data.defaultTeam !== undefined) {
    const team = data.defaultTeam;
    if (typeof team !== "string" || team === "" || team.length > MAX_TEAM_LENGTH) return null;
    chat.defaultTeam = team;
  }
  return chat;
}

export function clearChat(projectId: string): void {
  if (!projectId) return;
  try {
    storage()?.removeItem(chatStorageKey(projectId));
  } catch {
    // Blocked storage — nothing to clear.
  }
}

const REF_RE = /#(\d+)/g;

/** Keep only refs that some turn mentions (#id) and types that some remaining ref has. */
function prune(
  history: readonly TimedTurn[],
  refs: readonly WorkItemRef[],
  types: readonly WorkItemTypeAppearance[],
): { refs: WorkItemRef[]; types: WorkItemTypeAppearance[] } {
  const ids = new Set<number>();
  for (const turn of history) for (const m of turn.content.matchAll(REF_RE)) ids.add(Number(m[1]));
  const keptRefs = refs.filter((r) => ids.has(r.id));
  const typeNames = new Set(keptRefs.map((r) => r.type));
  return { refs: keptRefs, types: types.filter((t) => typeNames.has(t.name)) };
}

/**
 * Serializes and saves. Paths that no turn mentions are never saved (they
 * aren't linked anyway), at most MAX_PATH_REFS. Over the cap: first drop refs/types that no turn
 * mentions, then the types' icons (decoration, largest), and only after that the
 * oldest turns (pruning refs/types again for the turns that remain).
 */
export function saveChat(projectId: string, chat: PersistedChat): void {
  if (!projectId) return;
  // Rebuild the objects explicitly, so nothing else (e.g. proposals) tags along.
  let history: TimedTurn[] = chat.history.map(cleanTurn);
  let refs = chat.refs.map(({ id, title, type, state }) => ({ id, title, type, state }));
  let types = chat.types.map(({ name, color, iconDataUri, states }) => ({ name, color, iconDataUri, states }));
  const paths = (chat.paths ?? [])
    .filter((p) => history.some((turn) => turn.content.includes(p.path)))
    .slice(-MAX_PATH_REFS)
    .map(({ kind, path }) => ({ kind, path }));
  // Like the paths: only sources some turn mentions (others never become chips anyway).
  const marked = markedSourceKeys(history.map((turn) => turn.content));
  const sources = (chat.sources ?? [])
    .filter((src) => marked.has(src.key.toLowerCase()))
    .slice(-MAX_PATH_REFS)
    .map(({ key, kind, title, url, detail }) => ({ key, kind, title, url, ...(typeof detail === "string" && { detail }) }));
  // Same limit as on read — otherwise the whole chat would be rejected next time.
  const team = chat.defaultTeam;
  const defaultTeam = team && team.length <= MAX_TEAM_LENGTH ? team : undefined;
 // The cards, checked like on read; over the size cap they become summaries (oldest first) before anything else goes.
  let summarize = 0;
  // Only cards whose question is still there (like the code cards).
  const asked = new Set(history.filter((t) => t.role === "user").map((t) => t.at));
  const ownCards = (chat.cards ?? []).filter((c) => asked.has(c.at));
  let cards = savedCards(ownCards);
  // Only cards some turn shows ([item:<id>]); the others are never shown anyway.
  let items = (chat.items ?? [])
    .filter(isItemShape)
    .filter((x) => history.some((turn) => turn.content.includes(`[item:${x.id}]`)))
    .slice(-MAX_SAVED_ITEMS);
  // Code cards for a question that's still there (their `at` is the question turn's). A list card (wi-list) without a marker in
  // any response was a lookup and is never shown: it isn't saved and doesn't crowd out the shown cards.
  const answerTimes = new Set(history.filter((t) => t.role === "user").map((t) => t.at));
  const placed = (key: string) => history.some((t) => t.role === "assistant" && t.content.includes(`[card:${key}]`));
  let codeCards = (chat.codeCards ?? [])
    .map(parseCodeCard)
    .filter((c) => c !== null && answerTimes.has(c.at))
    .filter((c) => (c!.card as { kind?: unknown }).kind !== "wi-list" || placed((c!.card as { key: string }).key))
    .slice(-MAX_SAVED_CODE_CARDS);
  const replySuggestions = parseReplySuggestions(chat.replySuggestions);
  const serialize = () =>
    JSON.stringify({
      v: VERSION,
      history,
      refs,
      types,
      paths: paths.length ? paths : undefined,
      sources: sources.length ? sources : undefined,
      defaultTeam,
      items: items.length ? items : undefined,
      codeCards: codeCards.length ? codeCards : undefined,
      cards: cards.length ? cards : undefined,
      replySuggestions,
    });
  let serialized = serialize();
  if (serialized.length > MAX_PERSISTED_CHARS && codeCards.length > 0) {
    // Code cards first: they're the largest, and the response's text remains without them.
    codeCards = [];
    serialized = serialize();
  }
  while (serialized.length > MAX_PERSISTED_CHARS && cards.some((c) => c.chunks.length > 0)) {
    // Cards as summaries, oldest first: the status stays, the payload goes.
    cards = savedCards(ownCards, ++summarize);
    serialized = serialize();
  }
  if (serialized.length > MAX_PERSISTED_CHARS && items.length > 0) {
    // Cards before history: without card data the marker shows as a chip.
    items = [];
    serialized = serialize();
  }
  if (serialized.length > MAX_PERSISTED_CHARS) {
    ({ refs, types } = prune(history, refs, types));
    serialized = serialize();
  }
  if (serialized.length > MAX_PERSISTED_CHARS) {
    types = types.map((t) => ({ ...t, iconDataUri: null }));
    serialized = serialize();
  }
  if (serialized.length > MAX_PERSISTED_CHARS) {
    // Subtract the oldest turns based on their own serialized length (+1 for
    // the comma) instead of reserializing everything per dropped turn.
    let excess = serialized.length - MAX_PERSISTED_CHARS;
    let drop = 0;
    while (drop < history.length && excess > 0) {
      excess -= JSON.stringify(history[drop]).length + 1;
      drop++;
    }
    history = history.slice(drop);
    ({ refs, types } = prune(history, refs, types));
    serialized = serialize();
    // Safety net if the estimate wasn't enough.
    while (history.length > 0 && serialized.length > MAX_PERSISTED_CHARS) {
      history = history.slice(1);
      ({ refs, types } = prune(history, refs, types));
      serialized = serialize();
    }
  }
  if (history.length === 0) {
    // Nothing (that fits) to save — remove any old chat so it isn't
    // restored as if it were the current one.
    clearChat(projectId);
    return;
  }
  try {
    storage()?.setItem(chatStorageKey(projectId), serialized);
  } catch {
    // Quota full or storage blocked: no persistence. Remove any
    // older version rather than restore a stale chat.
    clearChat(projectId);
  }
}

/** The storage ChatPanel gets injected (the hub loads the module before the chat is shown). */
export interface ChatStore {
  load: (projectId: string) => PersistedChat | null;
  save: (projectId: string, chat: PersistedChat) => void;
  clear: (projectId: string) => void;
  /** Test questions (localStorage, see test-questions.ts): saves the question at `index`; false = it failed. */
  saveQuestion?: (projectId: string, history: readonly TimedTurn[], index: number) => boolean;
  countQuestions?: (projectId: string) => number;
  /** Opens the export view (an ADO dialog); `onClose` when it closes. The hub adds it (host.ts), so
   * the lazy storage doesn't pull in the SDK. */
  openQuestions?: (projectId: string, onClose: () => void) => unknown;
}

export const chatStore: ChatStore = {
  load: loadChat,
  save: saveChat,
  clear: clearChat,
  saveQuestion: (projectId, history, index) => saveQuestion(projectId, history, index, Date.now()),
  countQuestions,
};
