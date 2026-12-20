import { STARTERS, type Starter } from "./starters";
import { mentionAt, pickedQuery, referencedIds, referencedPeople, replaceMention } from "./mention";
import type { MentionOption } from "./MentionPopup";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ComponentType, ReactNode } from "react";
// Values straight from their files (not via the shared index), so the hub's initial script doesn't pull in more modules.
import { isPathRef } from "@boardmate/shared/src/dto";
import { type ChatTurn, type CreateProposal, type CreateWorkItemResponse, type LinkProposal, type NodeProposal, type PathRef, type PersonRef, type RecentRef, type SourceRef, type SseChunk, type WorkItemRef, type WorkItemTypeAppearance } from "@boardmate/shared";
import { fill, t } from "../i18n/en-chat";
import { ArrowUpIcon, CheckIcon, ContextIcon, CopyIcon, NewChatIcon, SaveIcon, StopIcon } from "../ui/icons";
import { modelDisplayName, validModelId } from "./model-names";
import { buildPathIndex } from "./path-index";
import type { MarkdownProps } from "./markdown";
import { copyText } from "./clipboard";
import { recentRefs } from "./recent-refs";
import { pushRecall, readRecall } from "./recall";
import { WorkItemChip } from "./WorkItemChip";
import { lazyCard } from "./lazy";
import { brandAvatar } from "../ui/brand";
import type { ChatProposal, ReadCurrent } from "./FieldProposalCard";
import type { CardEntry, ChatStore, PendingChunk, PersistedChat, TimedTurn } from "./chat-persistence";
import type { CardCtx } from "./CardStack";
import { isItemShape, parseSource, isCodeCardShape } from "./chunk-shapes";
import type { ReachCardsProps } from "./ReachCards";
import type { QuestionCardProps } from "./QuestionCard";
import type { CustomFieldProposal } from "@boardmate/shared/src/custom-fields";
import type { CreatedNode } from "../api/node-writer";
import { PROJECT_OFF_CODE } from "../api/project-off";
import { ProjectOffNotice } from "../ui/ProjectOffNotice";
import type { ProjectPathsResponse } from "@boardmate/shared";

// Lazy cards: chunks of their own that the hub fetches only when a proposal is shown.
// The field, link, move, node, custom field, create and plan cards share a chunk (proposal-cards).
const proposalCards = () => import("./proposal-cards");
// Phase D: one answer's cards (the writes, the locks and the trace turns live there too, out of the initial script).
const CardStack = lazyCard(async () => ({ default: (await proposalCards()).CardStack }));
// The # suggestion list: lazy, and without loading text (the list appears when it's ready).
const MentionPopup = lazyCard(
  async () => ({ default: (await import("./MentionPopup")).MentionPopup }),
  undefined,
  () => null,
);
const MentionRefs = lazyCard(
  async () => ({ default: (await import("./MentionPopup")).MentionRefs }),
  undefined,
  () => null,
);
// The work item and code cards and hiding repeated text share a lazy chunk (answer-cards).
const answerCards = () => import("./answer-cards");
// The work item card: lazy, checks the card; until then, or if the card is invalid, the chip is shown.
const ItemCard = lazyCard(
  async () => ({ default: (await answerCards()).CheckedItemCard }),
  undefined,
  (p) => p.fallback,
);
// AI errors and the AI service status: lazy part; until it has loaded the error shows as text and there's no status line.
const aiHealth = () => import("./ai-health");
const ChatErrorNotice = lazyCard(async () => ({ default: (await aiHealth()).ChatErrorNotice }), undefined, (p) => p.error.message);
const QuestionsButton = lazyCard(async () => ({ default: (await aiHealth()).QuestionsButton }), undefined, () => null);
// The reply suggestions (reply-suggestions chunk): lazy part that cleans the suggestions; until it has loaded nothing shows. Ships
// with the status line's chunk (loaded anyway when the chat opens), so the row doesn't cost a chunk of its own.
const ReplySuggestions = lazyCard(async () => ({ default: (await aiHealth()).ReplySuggestions }), undefined, () => null);
// The code cards (phase 4): lazy, check the card; invalid → nothing.
const CodeCard = lazyCard(async () => ({ default: (await answerCards()).CheckedCodeCard }));
const UnplacedCodeCards = lazyCard(async () => ({ default: (await answerCards()).UnplacedCodeCards }));
// A list of only #id references as the list card; the bullets until the chunk is there (and when it can't be a card).
const RefListCard = lazyCard(async () => ({ default: (await answerCards()).RefListCard }), undefined, (p) => p.fallback);
// The markdown renderer (the responses and the user's code/#id) is a chunk of its own that the hub preloads while
// the settings are read (preloadChatText in hub/index.tsx): the chat only shows once it's there, so a
// restored response never flickers. If it can't load, the text is shown verbatim.
const markdown = () => import("./markdown");
const plainText = (p: MarkdownProps) => <span className="md-plain">{p.text}</span>;
const Markdown = lazyCard(async () => ({ default: (await markdown()).Markdown }), undefined, plainText);
const RefText = lazyCard(async () => ({ default: (await markdown()).RefText }), undefined, plainText);
/** Fetches the markdown renderer in advance (errors are swallowed; the text is then shown verbatim). */
export const preloadChatText = () => Promise.all([Markdown.preload(), RefText.preload()]);

// Source chips (numbered), the origin line and the Sources cards: a chunk of its own. Until it has loaded
// (or if it can't load) none of them is shown.
const none = () => null;
const SourceChip = lazyCard(async () => ({ default: (await import("./SourceChip")).SourceChip }), undefined, none);
const SourcesRow = lazyCard(async () => ({ default: (await import("./SourceChip")).SourcesRow }), undefined, none);

export type { ChatProposal } from "./FieldProposalCard";

/** What the client sends besides the history (optional fields in ChatRequest). */
export interface ChatRunExtras {
  recentRefs: RecentRef[];
  /** People mentioned with @ in the message (at most 5). */
  mentionedPeople?: PersonRef[];
  /** Set on the first call after an iteration/area was created
   * (the engine then reads the paths again). */
  invalidatePaths?: boolean;
}

export interface ChatPanelProps {
  /** `extras` is optional for the caller: a run that doesn't take it works as before. */
  run: (messages: ChatTurn[], signal: AbortSignal, extras?: ChatRunExtras) => AsyncIterable<SseChunk>;
  /** Returns the work item as it ended up (title/type/state) when the writer can read it from the response. */
  onApproveProposal: (p: ChatProposal) => Promise<WorkItemRef | null | void>;
  /** Reads a field's live value for the field card: on clicking "Show
   * current", for State/Priority once when the card is shown, and for Replace
   * in rich fields on approval. The revision (if given) goes along with the approval. */
  onReadCurrent?: ReadCurrent;
  /** Creates an approved create proposal. Without it no create cards are shown. */
  onCreateWorkItem?: (p: CreateProposal) => Promise<CreateWorkItemResponse>;
  /** The project's iteration or area tree for the create card's pickers; null = couldn't
   * be read. Without it the pickers only have the conversation's paths and free text. */
  loadPaths?: (kind: "iteration" | "area") => Promise<ProjectPathsResponse | null>;
  /** The `#` suggestions' search in the project (POST /ai/work-items/suggest); without it only the conversation's work items. */
  suggestWorkItems?: (q: string) => Promise<WorkItemRef[]>;
  /** The chat's storage per project (sessionStorage). The hub loads it before the chat
   * is shown; without it (or without projectId) nothing is saved or restored. */
  store?: ChatStore;
  /** The `@` suggestions' people search (POST /ai/people/suggest); without it only @me. */
  suggestPeople?: (q: string) => Promise<PersonRef[]>;
  /** Writes an approved link. Without it no link cards are shown. */
  onApplyLink?: (p: LinkProposal) => Promise<void>;
  /** Creates an approved iteration/area (team = the default team on
   * addToTeam). `beforeSend` is called synchronously right before the write and answers
   * no if the card was discarded. Without it no node cards are shown. */
  onCreateNode?: (p: NodeProposal, team: string | undefined, beforeSend: () => boolean) => Promise<CreatedNode>;
  /** Writes an approved proposal for a custom field (field-proposal-v2). Without it no such cards are shown. */
  onApplyCustomField?: (p: CustomFieldProposal) => Promise<unknown>;
  /** The lazy cards for comments, artifact links, test suites ("ado-reach"), wiki pages and charts ("ado-insight").
   * Without it they aren't shown. */
  reachCards?: ComponentType<ReachCardsProps>;
  /** The assistant's structured questions (ask_user), a lazy part of the hub (the client announces "ask-user"). Without it
   * no question card is shown. */
  questionCard?: ComponentType<QuestionCardProps>;
  /** If set: "#<id>" references in messages and proposal cards become
   * clickable links (open in a new tab) instead of plain text. */
  workItemUrl?: (id: number) => string;
  /** If set: known iteration/area paths (from tool results) become
   * links in a new tab. `defaultTeam` is the project's default team if known. */
  pathUrl?: (ref: PathRef, defaultTeam: string | undefined) => string | undefined;
  /** The organization's root URL: wiki and repo sources are only linked under it
   * (Microsoft Learn sources always). Without it they become text. */
  orgUrl?: string;
  /** Clock (ms) for the double-click guard on Stop and the turns' timestamps;
   * injectable in tests. */
  now?: () => number;
  /** If set, the chat is saved per project in sessionStorage, so it survives
   * the hub's iframe being unloaded on navigation in ADO (see chat-persistence). */
  projectId?: string;
  /** Debounce (ms) for saving; injectable in tests. */
  saveDelayMs?: number;
  /** The hub knows the project has Project context (read at start, updated when
   * the tab saves) → the pill shows right away. `meta` overrides after each response. */
  hasProjectContext?: boolean;
  /** Click on the pill: switch to the Project context tab. */
  onOpenContext?: () => void;
  /** Configured model if known from the settings, so the label
   * can show before the first response. `meta` replaces it with the one actually used. */
  initialModel?: string;
  /** The project's name for the empty state's welcome ("What can I help with in <project>?"). */
  projectName?: string;
  /** A greeting and custom starters (when empty) instead of the hub's welcome and starter cards (the Insights panel). */
  intro?: { greeting: string; starters: ReactNode };
  /** Opens the test steps dialog for a test case (its card's "Test steps"); missing = no such button. */
  onOpenTestSteps?: (id: number) => void;
  /** Set on every render to the chat's send, so a question can be sent from outside (the Insights panel). */
  sendRef?: { current?: (text: string) => unknown };
  /** The input's placeholder; without it the hub's. */
  placeholder?: string;
  /** Boardmate is off for the project (the settings): the notice shows and the input is disabled. */
  projectOff?: boolean;
  /** The project settings page, for the off notice's link. */
  settingsUrl?: string;
}

/** "#<id>" as a chip (known ref with title), as a link to the work item in a new tab, or
 * as plain text without workItemUrl. Unknown ref or empty title → plain #id. */
function workItemRef(
  workItemUrl: ((id: number) => string) | undefined,
  refs: ReadonlyMap<number, WorkItemRef>,
  types: ReadonlyMap<string, WorkItemTypeAppearance>,
) {
  return (id: number, key: string): ReactNode => {
    const href = workItemUrl?.(id);
    const item = refs.get(id);
    if (item && item.title.trim() !== "") {
      return <WorkItemChip key={key} item={item} href={href} appearance={types.get(item.type)} />;
    }
    return href ? (
      <a key={key} className="wi-ref" href={href} target="_blank" rel="noopener noreferrer">
        #{id}
      </a>
    ) : (
      `#${id}`
    );
  };
}

const pathKey = (p: PathRef) => `${p.kind}:${p.path}`;

/** Small shared path icon for sprint and area (decoration, currentColor). */
const PATH_ICON = (
  <svg className="path-ref-icon" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
    <path d="M2 3h5v4H2zM9 9h5v4H9zM4.5 7v4H9" />
  </svg>
);

/** A known path as a link in a new tab (or text without pathUrl); `text` is shown instead of the path. */
function pathLink(pathUrl: ChatPanelProps["pathUrl"], team: string | undefined) {
  return (p: PathRef, key: string, text = p.path): ReactNode => {
    const href = pathUrl?.(p, team);
    if (!href) return text;
    const label = fill(t(p.kind === "iteration" ? "chat.pathIteration" : "chat.pathArea"), { path: p.path });
    return (
      <a key={key} className="path-ref" href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>
        {PATH_ICON}
        {text}
      </a>
    );
  };
}

/** How close to the bottom (px) the user can be for the view to follow new content. */
let nextProposalKey = 0;

/** How close to the bottom (px) the user can be for the view to follow new content. */
const NEAR_BOTTOM_PX = 80;
const COPY_FEEDBACK_MS = 1500;
/** A Stop click this soon after sending is the second half of a
 * double click on Send (the button swaps places) — not an intent to stop. */
const STOP_GUARD_MS = 400;
/** Wait time before the chat is saved after a change. */
const SAVE_DEBOUNCE_MS = 300;
const TIME_FORMAT = { hour: "2-digit", minute: "2-digit" } as const;
const DATE_FORMAT = { day: "numeric", month: "short" } as const;

/** "HH:MM" for a turn today, otherwise "d MMM HH:MM" (user locale). */
function formatTurnTime(at: number, nowMs: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString(undefined, TIME_FORMAT);
  if (d.toDateString() === new Date(nowMs).toDateString()) return time;
  return `${d.toLocaleDateString(undefined, DATE_FORMAT)} ${time}`;
}

function TurnTime({ at, nowMs }: { at: number; nowMs: number }) {
  const d = new Date(at);
  return (
    <time className="msg-time" dateTime={d.toISOString()} title={d.toLocaleString()}>
      {formatTurnTime(at, nowMs)}
    </time>
  );
}

/** To the engine: role + content, `interrupted` on interrupted turns — an
 * interrupted response is dropped only when the history doesn't fit, a stopped question without
 * a response is dropped when a new question follows — and `trace` on outcome lines, which are shortened first
 * in any language. Never `at`. */
export function toChatTurns(history: readonly TimedTurn[]): ChatTurn[] {
  return history.map(({ role, content, interrupted, trace }) => ({ role, content, ...(interrupted ? { interrupted: true } : {}), ...(trace ? { trace: true } : {}) }));
}

export function ChatPanel(props: ChatPanelProps) {
  const {
  run,
  suggestWorkItems,
  suggestPeople,
  store,
  workItemUrl,
  pathUrl,
  orgUrl,
  now = Date.now,
  projectId,
  saveDelayMs = SAVE_DEBOUNCE_MS,
  hasProjectContext = false,
  onOpenContext,
  initialModel,
  projectName,
  intro,
  onOpenTestSteps,
  sendRef,
  placeholder,
  projectOff,
  settingsUrl,
} = props;
  // The avatar in the ADO theme's variant (light or dark); brand.ts builds each variant once.
  const avatar = brandAvatar();
  // The saved chat (if any) is read once on mount. A response that was in progress when
  // the iframe was left isn't resumed — only the saved history is shown.
  const [restored] = useState(() => (projectId && store ? store.load(projectId) : null));
  const [history, setHistory] = useState<TimedTurn[]>(() => restored?.history ?? []);
  const [input, setInput] = useState("");
  // The engine answered "not enabled" (turned off after the page loaded): the same as projectOff.
  const [offSeen, setOffSeen] = useState(false);
  const off = projectOff || offSeen;
  // # suggestions: the caret position, dismissed query (Escape), the list's rows and the selection.
  const [caret, setCaret] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [mentionOptions, setMentionOptions] = useState<MentionOption[]>([]);
  // People @-mentioned in the conversation (display name → person), for chips and the request.
  const [people, setPeople] = useState<ReadonlyMap<string, PersonRef>>(new Map());
  // Where each picked @name was typed (position → name): a picked name followed by text isn't a new query.
  const [picks, setPicks] = useState<ReadonlyMap<number, string>>(new Map());
  const [mentionActive, setMentionActive] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  // The error chunk as it came (message, code, retryAfter); the error row (ai-health) chooses the action.
  const [error, setError] = useState<SseChunk | null>(null);
  // The question (and any started response) the latest error concerned, for Try again.
  const failedRef = useRef<{ user: TimedTurn; assistant: TimedTurn | null } | null>(null);
  // Phase D: every card in the conversation (chunks as they came, anchored to their question); CardStack renders them.
  // A plan whose run was in progress when the page unloaded is restored read-only.
  // Restored cards are locked copies: never applied again. One whose write had started may have gone through.
  const [cards, setCards] = useState<CardEntry[]>(() =>
    (restored?.cards ?? []).map((c) => {
      nextProposalKey = Math.max(nextProposalKey, c.key + 1);
      const wrote = c.touched && !c.settled;
      return {
        ...c,
        reply: -1,
        restored: true,
        ...(c.kind && { chunks: [{ type: c.kind } as PendingChunk], summary: true }),
        ...(wrote && { settled: { status: "uncertain" } }),
        ...(wrote && /^(applying|creating)$/.test(c.status ?? "") && { status: "uncertain" }),
      };
    }),
  );
  /** Every change to the cards goes through here, so the locks and the immediate save see it at once. */
  function setCardsNow(f: (prev: CardEntry[]) => CardEntry[]): void {
    const next = f(latestRef.current.cards);
    latestRef.current = { ...latestRef.current, cards: next };
    setCards(next);
  }
  const updateCard = (key: number, patch: Partial<CardEntry>) => setCardsNow((prev) => prev.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  const locksRef = useRef({ applying: new Set<number>(), rejected: new Set<number>(), sent: new Set<number>() });
  // A node has been created (or may have been): the next chat call asks the engine
  // to read the paths again.
  const invalidatePathsRef = useRef(false);
  // Incremented on New conversation (genRef is incremented per utterance).
  const convRef = useRef(0);
  const [sending, setSending] = useState(false);
  // Conversation-wide map of known work items. The engine sends the delta, so we
  // accumulate; a ref that arrives after the text upgrades already rendered #ids.
  const [refs, setRefs] = useState<ReadonlyMap<number, WorkItemRef>>(
    () => new Map((restored?.refs ?? []).map((r) => [r.id, r])),
  );
  // Conversation-wide map type name → ADO appearance; the engine only sends new types.
  const [types, setTypes] = useState<ReadonlyMap<string, WorkItemTypeAppearance>>(
    () => new Map((restored?.types ?? []).map((a) => [a.name, a])),
  );
  // Conversation-wide map of known paths (key kind:path), like refs.
  const [paths, setPaths] = useState<ReadonlyMap<string, PathRef>>(
    () => new Map((restored?.paths ?? []).map((p) => [pathKey(p), p])),
  );
  // Conversation-wide map of known sources (the sources chunk, key → source), like refs.
  const [sources, setSources] = useState<ReadonlyMap<string, SourceRef>>(
    () => new Map((restored?.sources ?? []).map((src) => [src.key, src])),
  );
  // Work item cards (the item chunk, key id): unchecked here, the card's chunk checks them.
  const [items, setItems] = useState<ReadonlyMap<number, { id: number }>>(
    // The shape is already checked in the storage (isItemShape).
    () => new Map(((restored?.items ?? []) as { id: number }[]).map((x) => [x.id, x])),
  );
  // Code cards (the code-card chunk, key → card and the question turn's time). Unchecked here.
  const [codeCards, setCodeCards] = useState<ReadonlyMap<string, { at: number; raw: unknown }>>(
    () => new Map((restored?.codeCards ?? []).map((c) => [(c.card as { key: string }).key, { at: c.at, raw: c.card }])),
  );
  // The project's default team for the sprint links (the paths chunk), if known.
  const [defaultTeam, setDefaultTeam] = useState<string | undefined>(() => restored?.defaultTeam);
  // The reply suggestions under the latest response: unchecked here (the lazy part cleans them), dropped on every send.
  const [suggestions, setSuggestions] = useState<string[] | undefined>(() => restored?.replySuggestions);
  const [stopped, setStopped] = useState(false);
  // The one live region for answers (outside the log, which isn't live): "Answer ready" when a response has finished.
  // Cleared when the next question is sent. Errors are alerts of their own; a stopped response says so on screen.
  const [announce, setAnnounce] = useState("");
  const wasSending = useRef(false);
  useEffect(() => {
    if (sending) setAnnounce("");
    else if (wasSending.current && !error && !stopped && !offSeen) setAnnounce(t("chat.answerReady"));
    wasSending.current = sending;
  }, [sending]);
  // The latest response was based on the team's Project context (the meta chunk). null = no
  // response yet → the hub's value applies. Not saved.
  const [metaContext, setMetaContext] = useState<boolean | null>(null);
  const contextActive = metaContext ?? hasProjectContext;
  // The hub changes the context (the tab saved) → the new value applies until the next meta.
  useEffect(() => setMetaContext(null), [hasProjectContext]);
  // The model that actually responded (meta); otherwise the configured one, if the hub knows it.
  const [model, setModel] = useState<string | null>(() => (validModelId(initialModel) ? initialModel : null));
  useEffect(() => {
    if (validModelId(initialModel)) setModel((m) => m ?? initialModel);
  }, [initialModel]);
  // Copy feedback for a given response (index in history).
  const [copyFeedback, setCopyFeedback] = useState<{ index: number; ok: boolean } | null>(null);
  // Test questions (localStorage via the storage): count in the project and questions saved in the view (the question turn's time).
  // Incremented when a test question is saved: the "Test questions (n)" button (lazy) reads the count again.
  const [questionsTick, setQuestionsTick] = useState(0);
  // The question turn's time → saved (true) or failed (false, storage blocked or full).
  const [savedQuestions, setSavedQuestions] = useState(new Map<number, boolean>());
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  // True if the user was near the bottom before the latest update. Measured in
  // onScroll (not after render, when the content has already grown).
  const nearBottomRef = useRef(true);
  const genRef = useRef(0);
  // The responses' sequence numbers: create proposals with the same number are collected in one card.
  const replyRef = useRef(0);
  const ctrlRef = useRef<AbortController | null>(null);
  // When the current utterance was sent (for the double-click guard in stop()).
  const sentAtRef = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // ↑ recall: the position in the earlier messages (-1 = the draft) and the draft it replaced.
  const recallRef = useRef({ at: -1, draft: "" });
  // The current utterance's turns: trace turns from approved changes can
  // be added to the history mid-stream, so the response turn is updated in place.
  const streamTurnsRef = useRef<{ user: TimedTurn; assistant: TimedTurn | null } | null>(null);
  // The turn Stop just marked: its "Response interrupted." is hidden while the stop note shows.
  const stoppedTurnRef = useRef<TimedTurn | null>(null);
  const renderRef = workItemRef(workItemUrl, refs, types);
  // Set per response in the history below: the response is done and can have sources (origin line and Sources card).
  let cited = false;
  // The latest question's time in the history below (the answer's list cards have it as `at`).
  let askedAt: number | undefined;
  const pathIndex = useMemo(() => buildPathIndex(paths.values()), [paths]);
  // The create card's suggestions for iteration/area: the conversation's known paths.
  const pathOptions = useMemo(() => {
    const out = { iteration: [] as string[], area: [] as string[] };
    for (const p of paths.values()) out[p.kind].push(p.path);
    return out;
  }, [paths]);
  const pathProps = pathUrl ? { paths: pathIndex, renderPath: pathLink(pathUrl, defaultTeam) } : {};
  // Hiding field lists, repeated sections and lists (item-text) is only needed once a work item, code or
  // field proposal card exists: lazy, like the cards. The field proposals belong to the latest response (the response after the last question).
  const [hideRepeats, setHideRepeats] = useState<typeof import("./item-text").hideCardRepeats | null>(null);
  useEffect(() => {
    if (items.size + codeCards.size + cards.length === 0 || hideRepeats) return;
    void answerCards().then(
      (m) => setHideRepeats(() => m.hideCardRepeats),
      () => {},
    );
  }, [items.size, codeCards.size, cards.length]);
  const lastQuestion = history.map((x) => x.role).lastIndexOf("user");
  const lastAsked = history[lastQuestion]?.at;
  // The latest answer's field suggestions: their text isn't repeated in the answer (hideCardRepeats).
  const fieldValues = cards
    .filter((c) => c.at === lastAsked && /^(proposal|field-)/.test(c.chunks[0].type))
    .map((c) => ({ newValue: String((c.chunks[0].proposal as { newValue?: unknown; addition?: unknown })?.newValue ?? (c.chunks[0].proposal as { addition?: unknown })?.addition ?? "") }));
  const fieldValuesKey = fieldValues.map((v) => v.newValue).join("\u0000");
  // The shown text per turn, kept until its inputs change: a streamed delta re-renders every turn, and the earlier
  // answers' text (and the cards) are the same as before.
  const shownRef = useRef(new WeakMap<TimedTurn, { fn: unknown; items: unknown; cards: unknown; complete: boolean; values: string; out: string }>());
  const shownText = (turn: TimedTurn, complete: boolean, latest: boolean): string => {
    if (!hideRepeats) return turn.content;
    const values = latest ? fieldValuesKey : "";
    const hit = shownRef.current.get(turn);
    if (hit && hit.fn === hideRepeats && hit.items === items && hit.cards === codeCards && hit.complete === complete && hit.values === values) return hit.out;
    const out = hideRepeats(turn.content, items, codeCards, complete, latest ? fieldValues : []);
    shownRef.current.set(turn, { fn: hideRepeats, items, cards: codeCards, complete, values, out });
    return out;
  };
  /** "[card:<key>]" on a line of its own: the code card if there is one, otherwise nothing. */
  const renderCard = (cardKey: string, key: string): ReactNode => {
    const c = codeCards.get(cardKey);
    return c ? <CodeCard key={key} raw={c.raw} workItemUrl={workItemUrl} renderRef={renderRef} types={types} /> : null;
  };
  /** The work item cards in a response: blocks with card data become cards (the first expanded, the rest
   * collapsed); inline and unknown IDs become chips (null → renderRef in Markdown). */
  const renderItemFor = () => {
    let shown = 0;
    return (id: number, block: boolean, key: string): ReactNode => {
      const raw = block ? items.get(id) : undefined;
      if (!raw) return null;
      return (
        <ItemCard
          key={key}
          raw={raw}
          fallback={renderRef(id, key)}
          collapsed={shown++ > 0}
          appearanceFor={(type) => types.get(type)}
          workItemUrl={workItemUrl}
          renderRef={renderRef}
          renderPath={renderKnownPath}
          onAsk={(text) => void send(text)}
          askDisabled={sending}
          onTestSteps={onOpenTestSteps}
        />
      );
    };
  };
  /** A path in a card: a link if it's known (the paths chunk), otherwise text. */
  const renderKnownPath = (kind: PathRef["kind"], path: string, text?: string): ReactNode => {
    const ref = paths.get(`${kind}:${path}`);
    return ref && pathUrl ? pathLink(pathUrl, defaultTeam)(ref, "p", text) : path;
  };
  // The streaming response turn, by identity: a trace turn can be added after it
  // (or before the first delta), so "the last turn" isn't always the response.
  const streamingTurn = sending ? (streamTurnsRef.current?.assistant ?? null) : null;
  // "Today" is decided against the injectable clock (timestamp with date otherwise).
  const nowMs = now();
  // The latest rendered state, for saves outside the debounced effect
  // (pagehide, new send).
  const latestRef = useRef({ history, refs, types, paths, sources, items, codeCards, defaultTeam, cards, sending, people, suggestions });
  latestRef.current = { history, refs, types, paths, sources, items, codeCards, defaultTeam, cards, sending, people, suggestions };

  /** What should be saved now. If a response is in progress the last turn is marked interrupted
   * (the response isn't resumed after navigation). Proposals are never included. */
  function snapshot(): PersistedChat {
    const l = latestRef.current;
    const stream = streamTurnsRef.current;
    const target = l.sending && stream ? (stream.assistant ?? stream.user) : null;
    const history = target
      ? l.history.map((turn) => (turn === target ? { ...turn, interrupted: true as const } : turn))
      : l.history;
    return {
      history,
      refs: [...l.refs.values()],
      types: [...l.types.values()],
      paths: [...l.paths.values()],
      sources: [...l.sources.values()],
      items: [...l.items.values()],
      codeCards: [...l.codeCards.values()].map(({ at, raw }) => ({ at, card: raw })),
      defaultTeam: l.defaultTeam,
      // saveChat only keeps plans whose run is in progress.
      // The cards with their status; checked again (and capped) in the storage. A card the lazy check rejected isn't saved.
      cards: l.cards
        .filter((c) => !c.invalid)
        .map(({ key, at, chunks, settled, status, created, plan, touched, busy, summary }) => ({
          key,
          at,
          chunks: summary ? [] : chunks,
          ...(summary && { kind: chunks[0].type }),
          settled,
          status,
          created,
          plan,
          ...((touched || busy) && { touched: true as const }),
        })),
      // Cleaned in the storage (cleanReplySuggestions); during a stream there are none.
      replySuggestions: l.sending ? undefined : l.suggestions,
    };
  }

  // Abort a response in progress when the chat unmounts — otherwise
  // the AI call (and its cost) keeps running for no one.
  useEffect(
    () => () => {
      ctrlRef.current?.abort();
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  // Save the chat (debounced) — but not during an ongoing stream, only once it's
  // done or stopped. Untouched proposal cards are saved as their chunks (pendingChunks).
  useEffect(() => {
    if (!projectId || sending) return;
    const timer = setTimeout(
      // The stream isn't running here, so snapshot() is exactly the rendered state.
      () => store?.save(projectId, snapshot()),
      saveDelayMs,
    );
    return () => clearTimeout(timer);
  }, [projectId, history, refs, types, paths, sources, items, defaultTeam, cards, sending, saveDelayMs, suggestions]);

  // Navigation in ADO unloads the iframe without the effects' cleanup running —
  // so save the latest state right away, EVEN mid-stream: that's exactly when
  // the user often navigates (e.g. to the work item the assistant looks up). The question and
  // the partial response are saved, with the response marked interrupted.
  useEffect(() => {
    if (!projectId) return;
    const flush = () => store?.save(projectId, snapshot());
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [projectId]);

  // Follow to the bottom when the content changes — but only if the user was already
  // near the bottom, so someone reading older messages isn't yanked away.
  useEffect(() => {
    const el = logRef.current;
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [history, status, cards, error, stopped, sending, refs, types, paths]);

  // Cards and chips also grow on their own after they're shown (the card's
  // current value, lazy parts, type icons) — without the panel's state
  // changing. Follow every change in the log, with the same near-bottom condition.
  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    const observer = new MutationObserver(() => {
      if (nearBottomRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  function onLogScroll(): void {
    const el = logRef.current;
    if (!el) return;
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
  }

  if (sendRef) sendRef.current = send;

  // Focus the input on load. `autoFocus` isn't enough: Preact (which
  // the extension ships with) only sets the attribute and doesn't focus on mount.
  useEffect(() => textareaRef.current?.focus(), []);

  // Auto-growing multi-line field — grows with the content up to the CSS
  // max-height, then scrolls internally (resize:none, see styles.css).
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    // border-box (see styles.css): scrollHeight lacks the border — add it.
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [input]);

  /** Sends `override` (a starter, leaves the draft untouched) or the input's text. */
  /** `drop`: turns removed first (Try again replaces the failed question and its response). */
  async function send(override?: string, drop?: ReadonlySet<TimedTurn>): Promise<void> {
    const text = (override ?? input).trim();
    if (!text || off) return;
    // A just-finished response can have a pending debounced save that the new
    // stream would otherwise abort (the effect skips while it runs) —
    // save that state synchronously first.
    if (projectId && !latestRef.current.sending) store?.save(projectId, snapshot());

    // Abort any ongoing stream and invalidate its updates —
    // the same pattern as M1's FieldActions.
    ctrlRef.current?.abort();
    const controller = new AbortController();
    ctrlRef.current = controller;
    const myGen = ++genRef.current;
    const reply = ++replyRef.current;
    const sentAt = now();
    sentAtRef.current = sentAt;
    // The user's own message and the response should be visible — follow to the bottom
    // even if they had scrolled up.
    nearBottomRef.current = true;

    // Enter while a response streams aborts it: mark the turn interrupted just
    // like stop() does, so it's shown and sent to the engine as interrupted.
    let base = drop ? history.filter((turn) => !drop.has(turn)) : history;
    const running = latestRef.current.sending ? streamTurnsRef.current : null;
    const cut = running && (running.assistant ?? running.user);
    if (cut) base = base.map((x) => (x === cut ? { ...x, interrupted: true as const } : x));

    const userTurn: TimedTurn = { role: "user", content: text, at: sentAt };
    const nextHistory: TimedTurn[] = [...base, userTurn];
    const streamTurns = { user: userTurn, assistant: null as TimedTurn | null };
    streamTurnsRef.current = streamTurns;
    setHistory(nextHistory);
    if (override === undefined) {
      if (projectId) pushRecall(projectId, text);
      recallRef.current.at = -1;
      setInput("");
      // New empty box: no dismissed # or @ and the caret first.
      setCaret(0);
      setDismissedAt(null);
      setPicks(new Map()); // the positions applied to the sent text
    }
    setStopped(false);
    setStatus(null);
    setError(null);
    setSuggestions(undefined);
    // An open question card answered in the composer instead (the card's own Send settles it first).
    setCardsNow((prev) => prev.map((c) => (c.chunks[0].type === "question-card" && !c.settled && !c.restored ? { ...c, settled: { status: "chat", at: sentAt } } : c)));
    // Phase D: earlier answers' cards stay (CardStack shows their outcome or that a newer suggestion replaced them).
    setSending(true);
    const invalidatePaths = invalidatePathsRef.current;
    invalidatePathsRef.current = false;

    let assistantText = "";
    // The response's timestamp is set when the response is created (first delta) and then stays.
    let assistantAt: number | null = null;
    /** The response failed (an error chunk, or the run threw): the error shows, a started response is marked interrupted. */
    const fail = (err: SseChunk): void => {
      setError(err);
      setSuggestions(undefined);
      // A started response the error aborted is marked interrupted (and sent that way to the engine).
      const partial = streamTurns.assistant;
      if (partial && !partial.interrupted) {
        const marked: TimedTurn = { ...partial, interrupted: true };
        streamTurns.assistant = marked;
        setHistory((prev) => prev.map((x) => (x === partial ? marked : x)));
      }
      // Try again removes just this question and its response, nothing else (trace turns remain).
      failedRef.current = { user: streamTurns.user, assistant: streamTurns.assistant };
    };
    try {
      const mentioned = referencedPeople(text, latestRef.current.people).slice(0, 5);
      const extras: ChatRunExtras = {
        recentRefs: recentRefs(nextHistory, latestRef.current.refs),
        ...(mentioned.length > 0 ? { mentionedPeople: mentioned } : {}),
        ...(invalidatePaths ? { invalidatePaths: true } : {}),
      };
      for await (const chunk of run(toChatTurns(nextHistory), controller.signal, extras)) {
        if (myGen !== genRef.current) return; // a newer utterance has taken over
        if (chunk.type === "meta") {
          setMetaContext(chunk.contextActive === true);
          if (validModelId(chunk.model)) setModel(chunk.model);
        } else if (chunk.type === "status" && chunk.text) {
          setStatus(chunk.text);
        } else if (chunk.type === "delta" && chunk.text) {
          assistantText += chunk.text;
          assistantAt ??= now();
          const prevTurn = streamTurns.assistant;
          const turn: TimedTurn = { role: "assistant", content: assistantText, at: assistantAt };
          streamTurns.assistant = turn;
          // In place (a trace turn may have been added after the response turn during the stream).
          setHistory((prev) =>
            prevTurn && prev.includes(prevTurn) ? prev.map((x) => (x === prevTurn ? turn : x)) : [...prev, turn],
          );
        } else if (chunk.type === "refs" && chunk.refs) {
          const incoming = chunk.refs;
          setRefs((prev) => {
            const next = new Map(prev);
            for (const r of incoming) next.set(r.id, r);
            return next;
          });
        } else if (chunk.type === "paths" && Array.isArray(chunk.paths)) {
          const incoming = chunk.paths.filter(isPathRef);
          if (incoming.length > 0) {
            setPaths((prev) => {
              const next = new Map(prev);
              for (const p of incoming) next.set(pathKey(p), { kind: p.kind, path: p.path });
              return next;
            });
          }
          if (typeof chunk.defaultTeam === "string" && chunk.defaultTeam !== "") setDefaultTeam(chunk.defaultTeam);
        } else if (chunk.type === "sources" && Array.isArray(chunk.sources)) {
          // Validated as when read from storage; invalid entries are dropped.
          const incoming = chunk.sources.map(parseSource).filter((src) => src !== null);
          setSources((prev) => {
            const next = new Map(prev);
            for (const src of incoming) next.set(src.key, src);
            return next;
          });
        } else if (chunk.type === "code-card" && isCodeCardShape(chunk.codeCard)) {
          // The question turn's time is the anchor: the cards come before the response's text.
          const card = chunk.codeCard;
          setCodeCards((prev) => new Map(prev).set(card.key, { at: sentAt, raw: card }));
        } else if (chunk.type === "item" && isItemShape(chunk.item)) {
          const card = chunk.item;
          setItems((prev) => new Map(prev).set(card.id, card));
        } else if (chunk.type === "types" && chunk.types) {
          const incoming = chunk.types;
          setTypes((prev) => {
            const next = new Map(prev);
            for (const a of incoming) next.set(a.name, a);
            return next;
          });
        } else if (chunk.type === "reply-suggestions") {
          setSuggestions(chunk.replySuggestions);
        } else if (takeProposal(chunk, reply, sentAt)) {
          // Proposal cards (field, create, move, link, node, custom field, plan).
        } else if (chunk.type === "error" && chunk.code === PROJECT_OFF_CODE) {
          // Off for the project: the notice instead of an error; the question goes back to the input.
          setOffSeen(true);
          setHistory((prev) => prev.filter((x) => x !== streamTurns.user));
          if (override === undefined) setInput(text);
        } else if (chunk.type === "error") {
          fail(chunk.message ? chunk : { ...chunk, message: t("error.generic") });
        } else if (chunk.type === "turn-tools" && (chunk.firstTool === null || typeof chunk.firstTool === "string")) {
          // The response's first tool on the question turn: only then can the question be saved as a test question.
          const asked = streamTurns.user;
          streamTurns.user = { ...asked, tool: chunk.firstTool };
          setHistory((prev) => prev.map((x) => (x === asked ? streamTurns.user : x)));
        } else if (chunk.type === "done") {
          setStatus(null);
        }
      }
    } catch (e: unknown) {
      // A thrown run (network, a bug in a chunk handler): unless Stop or a newer question took over, it's an error.
      if (myGen === genRef.current && !controller.signal.aborted) {
        console.error("Boardmate: the chat's response failed", e);
        fail({ type: "error", message: t("error.generic") });
      }
    } finally {
      if (myGen === genRef.current) setSending(false);
      if (streamTurnsRef.current === streamTurns) streamTurnsRef.current = null;
    }
  }

  /** Abort the response in progress but keep what has arrived. The response turn — or,
   * before the first delta, the question — is marked interrupted (sent that way to the engine). */
  function stop(): void {
    if (now() - sentAtRef.current < STOP_GUARD_MS) return; // double click on Send
    ctrlRef.current?.abort();
    genRef.current++; // late chunks from the aborted stream are ignored
    setSending(false);
    const stream = streamTurnsRef.current;
    const target = stream && (stream.assistant ?? stream.user);
    if (target) {
      const marked: TimedTurn = { ...target, interrupted: true };
      stoppedTurnRef.current = marked;
      setHistory((prev) => prev.map((x) => (x === target ? marked : x)));
    }
    streamTurnsRef.current = null;
    setStatus(null);
    setSuggestions(undefined);
    setStopped(true);
    textareaRef.current?.focus();
  }

  /** Try again: the same question again; the failed question and any started response are removed. */
  function retryLast(): void {
    const failed = failedRef.current;
    if (!failed) return;
    void send(failed.user.content, new Set(failed.assistant ? [failed.user, failed.assistant] : [failed.user]));
  }

  /** Clear the conversation (the draft in the input is kept). */
  function newConversation(): void {
    ctrlRef.current?.abort();
    genRef.current++;
    convRef.current++;
    if (projectId) store?.clear(projectId);
    streamTurnsRef.current = null;
    setHistory([]);
    setRefs(new Map());
    setTypes(new Map());
    setPaths(new Map());
    setSources(new Map());
    setItems(new Map());
    setCodeCards(new Map());
    setPeople(new Map());
    setPicks(new Map());
    setDefaultTeam(undefined);
    setCardsNow(() => []);
    setSuggestions(undefined);
    setError(null);
    setStatus(null);
    setStopped(false);
    setSending(false);
    setMetaContext(null);
    setCopyFeedback(null);
    textareaRef.current?.focus();
  }

  function copy(index: number, text: string): void {
    const show = (ok: boolean) => {
      setCopyFeedback({ index, ok });
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopyFeedback(null), COPY_FEEDBACK_MS);
    };
    copyText(text, show);
  }

  /**
   * A proposal chunk from the stream — or from storage on restore — becomes a card under the answer to the question
   * asked at `at`. The payload is unchecked: the lazy cards check it. true = proposal chunk.
   */
  function takeProposal(chunk: SseChunk, reply: number, at: number): boolean {
    const { type } = chunk;
    const field = type === "field-proposal-v2" ? "customFieldProposal" : type === "analytics-chart" ? "chart" : /^field-/.test(type) ? "proposal" : type.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
    if (!/^(proposal|field-(append|tags|proposal-v2)|analytics-chart|question-card)$|-proposal$/.test(type)) return false;
    const payload = (chunk as unknown as Record<string, unknown>)[field];
    if (typeof payload !== "object" || payload === null) return true;
    const card = { type, [field]: payload } as PendingChunk;
    setCardsNow((prev) => {
      // Create proposals in the same response go in the same card.
      const last = prev.at(-1);
      if (type === "create-proposal" && last && last.reply === reply && last.chunks[0].type === type) {
        return [...prev.slice(0, -1), { ...last, chunks: [...last.chunks, card] }];
      }
      return [...prev, { key: nextProposalKey++, at, reply, chunks: [card] }];
    });
    return true;
  }

  /** A client-generated assistant turn that tells the outcome of an approved write, for the card `card`.
   * Saved and sent to the engine like any other turn; not shown while its card shows the outcome. */
  function addTrace(content: string, card: number): void {
    // The card's conversation is gone (New conversation): no trace.
    if (!latestRef.current.cards.some((c) => c.key === card)) return;
    setHistory((prev) => [...prev, { role: "assistant", content, at: now(), trace: true, card }]);
    // The reply suggestions described the state before the change: they disappear, the next response gives new ones.
    setSuggestions(undefined);
  }


  const cardCtx: CardCtx = {
    p: props,
    all: cards,
    latest: () => latestRef.current.cards,
    update: updateCard,
    touch: (key) => {
      // Storage follows IMMEDIATELY (no debounce): a card that has already written must never come back as untouched.
      updateCard(key, { touched: true });
      if (projectId) store?.save(projectId, snapshot());
    },
    addTrace,
    setRef: (r) => setRefs((prev) => new Map(prev).set(r.id, r)),
    addPath: (r) => setPaths((prev) => new Map(prev).set(pathKey(r), r)),
    invalidatePaths: () => (invalidatePathsRef.current = true),
    locks: locksRef.current,
    now,
    renderRef,
    renderPath: renderKnownPath,
    types,
    refs,
    defaultTeam,
    pathOptions,
    ask: (text) => void send(text),
  };
  const anchors = new Set(history.filter((x) => x.role === "user").map((x) => x.at));
  /** The cards answering the question asked at `at` (undefined: cards whose question is gone, e.g. after Try again). */
  const stack = (at: number | undefined) => {
    const mine = cards.filter((c) => (at === undefined ? !anchors.has(c.at) : c.at === at));
    return mine.length > 0 && <CardStack key={`c${at}`} entries={mine} ctx={cardCtx} />;
  };

  // # suggestions: the query at the caret, unless it was dismissed with Escape.
  const mention = mentionAt(input, caret, pickedQuery(picks));
  const mentionOpen = mention !== null && mention.start !== dismissedAt;
  const activeIndex = Math.min(mentionActive, mentionOptions.length - 1);
  const activeOption = mentionOpen ? mentionOptions[activeIndex] : undefined;
  const referenced = referencedIds(input, (id) => refs.has(id));
  const referencedPersons = referencedPeople(input, people);

  function setText(text: string, at: number): void {
    setInput(text);
    setCaret(at);
    const el = textareaRef.current;
    if (el) {
      el.value = text;
      el.focus();
      el.setSelectionRange(at, at);
    }
  }

  function pickMention(option: MentionOption): void {
    if (!mention) return;
    const next = replaceMention(input, mention, caret, option.insert);
    const { item, person } = option;
    if (item) setRefs((prev) => (prev.has(item.id) ? prev : new Map(prev).set(item.id, item)));
    if (person) {
      // The same display name twice: the latest pick applies (the text can't tell them apart).
      setPeople((prev) => new Map(prev).set(person.displayName, person));
      setPicks((prev) => new Map(prev).set(mention.start, person.displayName));
    }
    setMentionOptions([]);
    setText(next.text, next.caret);
  }

  /** Keys when the list is open; true = handled (nothing is sent). */
  function mentionKey(e: { key: string; shiftKey: boolean }): boolean {
    if (!mentionOpen || !mention) return false;
    // Nothing to close (the list is loading or empty): Escape passes on.
    if (mentionOptions.length === 0) return false;
    if (e.key === "Escape") {
      setDismissedAt(mention.start);
      return true;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const n = mentionOptions.length;
      setMentionActive((a) => (Math.min(a, n - 1) + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
      return true;
    }
    if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
      if (activeOption) pickMention(activeOption);
      return true;
    }
    return false;
  }

  /** A starter card fills in the input (the user sends); a text ending in `#` opens the # list. */
  function startWith(item: Starter): void {
    const text = t(item.text ?? item.title);
    setDismissedAt(null);
    setText(text, text.length);
  }

  // A write is in progress: New conversation would drop the card and its outcome.
  const writeInFlight = cards.some((c) => c.busy);
  // The latest answer's card is waiting for the user's decision (or writing). A card the lazy check rejected is invalid,
  // and a plan interrupted on reload isn't waiting.
  const waiting = writeInFlight || cards.some((c) => c.at === lastAsked && !c.settled && !c.touched && !c.invalid && !c.restored && c.chunks[0].type !== "analytics-chart");

  // An open question card: the composer invites an answer in the user's own words.
  const hint = waiting && cards.some((c) => c.at === lastAsked && c.chunks[0].type === "question-card" && !c.settled && !c.invalid) ? t("chat.answerOwnWords") : (placeholder ?? t("chat.placeholder"));

  return (
    <div className="chat-panel">
      <div className="chat-box">
        <header className="chat-toolbar">
          {contextActive ? (
            <button
              type="button"
              className="chat-context-pill"
              title={t("chat.contextActiveTitle")}
              aria-label={t("chat.contextActive")}
              onClick={onOpenContext}
            >
              <ContextIcon />
              {t("chat.contextPill")}
            </button>
          ) : null}
          {model ? (
            <span className="chat-model" data-testid="chat-model" title={model}>
              {modelDisplayName(model)}
            </span>
          ) : null}
          {projectId && store?.countQuestions && <QuestionsButton store={store} projectId={projectId} tick={questionsTick} />}
          <button
            type="button"
            className="btn-ghost btn-small chat-new"
            disabled={(history.length === 0 && !sending) || writeInFlight}
            onClick={newConversation}
          >
            <NewChatIcon />
            {t("chat.newConversation")}
          </button>
        </header>

        {/* Not live itself: a streamed answer would be read delta by delta (and the cards' statuses twice). The
            visually hidden status after it says when an answer is ready. */}
        <div className="chat-log" ref={logRef} onScroll={onLogScroll} role="log" aria-live="off">
          {/* The thread: one centred, readable column. */}
          <div className="chat-thread">
          {/* The Insights panel's greeting is a permanent part of its chat, not a placeholder — it stays
              through the whole conversation but is never sent in the history to the engine. */}
          {intro && (
            <div className="msg" data-role="assistant">
              <img className="msg-avatar" src={avatar} alt="" />
              <div className="bubble">{intro.greeting}</div>
            </div>
          )}

          {history.length === 0 && !sending && (intro ? (
            intro.starters
          ) : (
            <div className="chat-welcome">
              <img className="chat-welcome-mark" src={avatar} alt="" />
              <h2 className="chat-welcome-title">{projectName ? fill(t("chat.welcome"), { project: projectName }) : t("chat.welcomePlain")}</h2>
              <p className="chat-welcome-sub">{t("chat.welcomeSub")}</p>
              <div className="starter-cards">
                {STARTERS.map((item) => (
                  <button key={item.title} type="button" className="starter-card" disabled={off} onClick={() => startWith(item)}>
                    <span className="starter-card-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                    <span className="starter-card-text">
                      <span className="starter-card-title">{t(item.title)}</span>
                      <span className="starter-card-sub">{t(item.sub)}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}

          {history.flatMap((turn, i) => {
            if (turn.role === "user") askedAt = turn.at;
            // Phase D: the answer's cards after its last turn other than outcome lines (those come later). One flat keyed list,
            // so a card group that moves (the answer's text arrives after the cards) is moved, never remounted mid-write.
            let next = i + 1;
            while (history[next]?.trace) next++;
            const after = !turn.trace && history[next]?.role !== "assistant" && stack(askedAt);
            if (turn.trace) {
              // An approved change's outcome: hidden while its card shows the outcome; without the card (an older chat) the line shows.
              return [
                <div key={i} className="msg msg-trace" data-role="assistant" hidden={cards.some((c) => c.key === turn.card)}>
                  <p className="msg-outcome">
                    <CheckIcon />
                    <RefText text={turn.content} renderRef={renderRef} {...pathProps} />
                  </p>
                </div>,
              ];
            }
            // One avatar per assistant turn: answers that follow another assistant turn continue its column.
            const lead = turn.role === "assistant" && history[i - 1]?.role !== "assistant";
            return [
            <div key={i} className={lead || turn.role === "user" ? "msg" : "msg is-cont"} data-role={turn.role}>
              {lead && (
                <img className="msg-avatar" src={avatar} alt="" />
              )}
              {/* Only the assistant's responses are parsed as markdown; the user's text is shown
                  verbatim (pre-wrap) with #id linking and code (block + inline). */}
              {turn.role === "assistant" ? (
                <div className="bubble-col">
                  <div className="bubble bubble-md">
                    {/* The origin line ("From the project wiki" …) and the Sources cards: only once the response is done,
                        and only if it can have sources. */}
                    {(cited = turn !== streamingTurn && sources.size > 0 && /\[source:/i.test(turn.content)) && (
                      <SourcesRow text={turn.content} sources={sources} origin />
                    )}
                    <Markdown
                      text={shownText(turn, turn !== streamingTurn, i > lastQuestion)}
                      renderRef={renderRef}
                      renderSource={(k, key) => <SourceChip key={key} k={k} text={turn.content} sources={sources} orgUrl={orgUrl} />}
                      renderItem={renderItemFor()}
                      renderCard={renderCard}
                      renderRefList={(entries, fallback, key) => (
                        <RefListCard key={key} entries={entries} fallback={fallback} refs={refs} cards={codeCards} anchor={askedAt} text={turn.content} workItemUrl={workItemUrl} types={types} />
                      )}
                      complete={turn !== streamingTurn}
                      {...pathProps}
                    />
                    {codeCards.size > 0 && history[i - 1]?.role === "user" && (
                      <UnplacedCodeCards cards={codeCards} anchor={history[i - 1].at} text={turn.content} workItemUrl={workItemUrl} renderRef={renderRef} />
                    )}
                    {cited && <SourcesRow text={turn.content} sources={sources} orgUrl={orgUrl} />}
                  </div>
                  {/* Timestamp and Copy: shown on hover and when focus is inside the message (see styles.css). */}
                  <div className="bubble-footer">
                    <TurnTime at={turn.at} nowMs={nowMs} />
                    {turn !== streamingTurn && (
                      <>
                        {copyFeedback?.index === i && (
                          <span className="copy-feedback" role="status">
                            {copyFeedback.ok ? t("chat.copied") : t("chat.copyFailed")}
                          </span>
                        )}
                        <button
                          type="button"
                          className="btn-ghost btn-icon"
                          aria-label={t("chat.copy")}
                          title={t("chat.copy")}
                          onClick={() => copy(i, turn.content)}
                        >
                          <CopyIcon />
                        </button>
                      </>
                    )}
                  </div>
                  {turn.interrupted && !(stopped && turn === stoppedTurnRef.current) && (
                    <p className="chat-stopped" data-testid="chat-interrupted">
                      {t("chat.interrupted")}
                    </p>
                  )}
                </div>
              ) : (
                <div className="bubble-col">
                  <div className="bubble">
                    <RefText text={turn.content} renderRef={renderRef} {...pathProps} />
                  </div>
                  <div className="bubble-footer">
                    <TurnTime at={turn.at} nowMs={nowMs} />
                    {savedQuestions.get(turn.at) === false && (
                      <span role="status" className="copy-feedback">
                        {t("error.generic")}
                      </span>
                    )}
                    {turn.tool !== undefined && projectId && store?.saveQuestion && (
                      <button
                        type="button"
                        className="btn-ghost btn-icon msg-save"
                        aria-label={t(savedQuestions.get(turn.at) ? "chat.questionSaved" : "chat.saveQuestion")}
                        onClick={() => {
                          const ok = store.saveQuestion!(projectId, history, i);
                          setSavedQuestions(new Map(savedQuestions).set(turn.at, ok));
                          setQuestionsTick((n) => n + 1);
                        }}
                      >
                        {savedQuestions.get(turn.at) ? <CheckIcon /> : <SaveIcon />}
                      </button>
                    )}
                  </div>
                  {turn.interrupted && !(stopped && turn === stoppedTurnRef.current) && (
                    <p className="chat-stopped" data-testid="chat-interrupted">
                      {t("chat.interrupted")}
                    </p>
                  )}
                </div>
              )}
            </div>,
            after,
            ];
          })}
          {stack(undefined)}

          {sending && !status && !streamingTurn && (
            <div className="msg" data-role="assistant" data-testid="chat-typing">
              <img className="msg-avatar" src={avatar} alt="" />
              <div className="bubble">
                <span className="typing-dots" role="status" aria-label={t("chat.typing")}>
                  <span aria-hidden="true" />
                  <span aria-hidden="true" />
                  <span aria-hidden="true" />
                  <span className="sr-only">{t("chat.typing")}</span>
                </span>
              </div>
            </div>
          )}

          {stopped && !sending && (
            <p className="chat-stopped" data-testid="chat-stopped">
              {t("chat.stopped")}
            </p>
          )}

          {status ? (
            <p className="chat-status" data-testid="chat-status" role="status">
              <span className="dt-spinner" />
              {status}
            </p>
          ) : null}
          {error ? (
            <ChatErrorNotice error={error} onRetry={sending ? undefined : retryLast} onNewConversation={newConversation} />
          ) : null}

          {/* The reply suggestions: not while sending, after an error or stop, or while a card is waiting for the user. */}
          {suggestions && !sending && !error && !stopped && !waiting && (
            <ReplySuggestions raw={suggestions} onAsk={(text: string) => void send(text)} />
          )}
          </div>
        </div>

        {(referenced.length > 0 || referencedPersons.length > 0) && (
          <MentionRefs
            ids={referenced}
            refs={refs}
            people={referencedPersons}
            onRemove={async (ref: number | PersonRef) => {
              const m = await import("./MentionPopup");
              const text = typeof ref === "number" ? m.removeReference(input, ref) : m.removePerson(input, ref.displayName);
              setText(text, text.length);
            }}
          />
        )}

        {mentionOpen && mention && (
          <MentionPopup
            listId="chat-mentions"
            label={t("chat.mentionList")}
            trigger={mention.trigger}
            query={mention.query}
            refs={refs}
            suggest={suggestWorkItems}
            suggestPeople={suggestPeople}
            appearanceFor={(type: string) => types.get(type)}
            active={Math.max(0, activeIndex)}
            onOptions={(options: MentionOption[]) => {
              setMentionOptions(options);
              setMentionActive(0);
            }}
            onPick={pickMention}
          />
        )}

        <p className="sr-only" role="status" data-testid="chat-announce">
          {announce}
        </p>

        {off && <ProjectOffNotice href={settingsUrl} />}
        <div className="chat-composer">
          <div className="chat-input-row">
            <textarea
              ref={textareaRef}
              rows={1}
              autoFocus
              disabled={off}
              aria-disabled={off}
              aria-label={hint}
              placeholder={hint}
              value={input}
              aria-autocomplete="list"
              aria-controls={mentionOpen && mentionOptions.length > 0 ? "chat-mentions" : undefined}
              aria-activedescendant={activeOption ? `chat-mentions-${activeIndex}` : undefined}
              onInput={(e) => {
                const el = e.currentTarget;
                recallRef.current.at = -1;
                setInput(el.value);
                setCaret(el.selectionStart ?? el.value.length);
                if (dismissedAt !== null && mentionAt(el.value, el.selectionStart ?? el.value.length)?.start !== dismissedAt) {
                  setDismissedAt(null);
                }
              }}
              onClick={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
              onKeyUp={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
                  setCaret(e.currentTarget.selectionStart ?? 0);
                }
              }}
              onKeyDown={(e) => {
                // IME composition: Enter/Tab/arrows belong to the input method (confirming a candidate), never to us.
                if ((e as unknown as KeyboardEvent).isComposing || e.keyCode === 229) return;
                if (mentionKey(e)) {
                  e.preventDefault();
                  return;
                }
                // ↑ at the very start (or in an empty box) recalls earlier messages, ↓ goes forward to the draft; anywhere
                // else the arrows move the caret as usual (multi-line editing).
                const el = e.currentTarget;
                const r = recallRef.current;
                const up = e.key === "ArrowUp";
                if (projectId && !mentionOpen && (up || (e.key === "ArrowDown" && r.at >= 0)) && el.selectionStart === 0 && el.selectionEnd === 0 && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
                  const list = readRecall(projectId);
                  if (list.length === 0) return;
                  if (r.at < 0) r.draft = input;
                  r.at = up ? Math.max(0, (r.at < 0 ? list.length : r.at) - 1) : r.at + 1;
                  const text = r.at < list.length ? list[r.at] : r.draft;
                  if (r.at >= list.length) r.at = -1;
                  e.preventDefault();
                  setText(text, 0);
                  return;
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            {/* Icon buttons inside the field; the name is visually hidden text (also what tests find). */}
            {sending ? (
              <button type="button" className="btn-primary chat-send is-stop" title={t("chat.stop")} onClick={stop}>
                <StopIcon />
                <span className="sr-only">{t("chat.stop")}</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary chat-send"
                title={t("chat.send")}
                disabled={off || !input.trim()}
                aria-disabled={off}
                onClick={() => void send()}
              >
                <ArrowUpIcon />
                <span className="sr-only">{t("chat.send")}</span>
              </button>
            )}
            {sending ? <span data-testid="chat-sending" /> : null}
          </div>
          {/* The chat's AI label (AI transparency): always visible under the input, never hideable. */}
          <p className="chat-hint">
            {t("chat.composerHint")}
            <span data-testid="ai-disclaimer">{t("chat.aiNote")}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
