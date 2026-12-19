import { MAX_FIELD_CHARS } from "@boardmate/shared";
import type { ChatMessage } from "@boardmate/shared/src/ai/chat-provider";
import { withProjectContext } from "@boardmate/shared/src/ai/fence";
import { normalizeTurns, type Turn } from "./normalize-turns";

/** At most this many turns (after normalization) are sent to the model. */
export const HISTORY_MAX_TURNS = 20;
/** At most this many characters of older history are sent to the model. The latest
 * user turn (and any turns after it) does not count — a long question should not
 * push out all context; it is instead truncated at MAX_FIELD_CHARS. */
export const HISTORY_MAX_CHARS = 8000;
/**
 * Appended to the latest user turn when there is project context: a long
 * history otherwise drowns the system instruction. Same user turn — does not break
 * strict chat templates' alternation. Not shown to the user and not saved.
 */
export const CONTEXT_REMINDER = "\n\n(Follow the project's instructions.)";

/** An incoming turn. `interrupted` is set by the client on answers that were cut off mid-
 * stream, and on a question that was stopped before any answer came. */
export interface HistoryTurn extends Turn {
  interrupted?: boolean;
  /** Set by the client on an outcome line it wrote after an approved change (any language). */
  trace?: boolean;
}

export interface HistoryLimits {
  maxTurns: number;
  maxChars: number;
}

export interface WindowedHistory {
  turns: Turn[];
  /** True if the history was compressed or truncated (not sent verbatim). */
  truncated: boolean;
}

/** The window's limits: config (CHAT_HISTORY_MAX_TURNS/_CHARS) or the defaults. */
export function historyLimits(config: { chatHistoryMaxTurns?: number; chatHistoryMaxChars?: number }): HistoryLimits {
  return {
    maxTurns: config.chatHistoryMaxTurns ?? HISTORY_MAX_TURNS,
    maxChars: config.chatHistoryMaxChars ?? HISTORY_MAX_CHARS,
  };
}

// The client's trace turns (extension i18n: chat.traceCreated,
// chat.traceAppended, chat.traceReplaced, chat.traceChanged,
// chat.traceTagAdded, chat.traceTagRemoved, chat.traceAssigned,
// chat.traceUnassigned, chat.traceMoved, chat.traceMovedOne,
// chat.traceLinkedChild, chat.traceLinkedRelated, chat.traceUnlinked,
// chat.traceMaybeCreated, chat.traceMaybeSaved, chat.tracePlan, chat.tracePlanInterrupted —
// trace-templates.test.ts keeps
// the templates and the patterns together). The engine only sees role/content, so they are recognized
// by the text — and only on assistant turns. A model text that happens to match
// is compressed just as harmlessly.
const TRACE_CREATED = /^Created #(\d+)(?: [^\n]*)?$/;
const TRACE_FIELD = /^(?:Added text to|Updated) [^\n]{1,120} on #\d+\.$/;
/** The tag ≤ 100 characters, the state ≤ 128 (shared/field-proposals.ts). */
const TRACE_TAG = /^(?:Added tag [^\n]{1,100} to|Removed tag [^\n]{1,100} from) #\d+\.$/;
/** State ≤ 128, path (iteration/area) ≤ 400 (MAX_CREATE_PATH_LENGTH). */
const TRACE_CHANGED = /^Changed (?:State|Status|Priority|Iteration|Area|Area path|Title) on #\d+ to [^\n]{1,400}\.$/;
/** Move of several work items, possibly with the number that failed. */
const TRACE_MOVED = /^Moved \d+ work items? to [^\n]{1,400}?(?: \(\d+ failed\))?\.$/;
const TRACE_LINK = /^(?:Linked #\d+ as (?:child of|related to)|Removed the link between #\d+ and) #\d+\.$/;
/** The creation may have gone through; the title ≤ 255 (MAX_TITLE_LENGTH) is kept —
 * the prompt rule compares it with a new create proposal. */
const TRACE_MAYBE_CREATED =
  /^Creating "[^\n]{1,255}" may have gone through — check in Azure DevOps before you try again\.$/;
/** A change that may have been saved (network error on the write) — kept verbatim. */
const TRACE_MAYBE_SAVED =
  /^The change to [^\n]{1,120} on #\d+ may have gone through — check in Azure DevOps before you try again\.$/;
/** A custom field (custom.traceChanged): the field's name ≤ 120, the value ≤ 400. */
const TRACE_CUSTOM = /^Changed the field [^\n]{1,120} on #\d+ to [^\n]{1,400}\.$/;
/** A plan's outcome (chat.tracePlan/tracePlanInterrupted), possibly with the new ids. */
const TRACE_PLAN =
  /^The plan (?:ran|was interrupted when the page reloaded): \d+ done, \d+ failed, \d+ skipped\.(?: Created #\d+(?:, #\d+)*\.)?$/;
/** The reach cards (extension i18n/en-reach.ts): a comment, an artifact link (label ≤ 300), test cases added to a suite
 * and a new suite (names ≤ 256), a wiki page (path ≤ 1000), and a comment or wiki page that may have gone through (kept verbatim). */
const TRACE_REACH =
  /^(?:Commented on #\d+|(?:Linked|Removed the link from) #\d+ to [^\n]{1,300}|Added \d+ test case\(s\) to the suite [^\n]{1,256}|Created the test suite [^\n]{1,256} under [^\n]{1,256}|The comment on #\d+ may have gone through — check in Azure DevOps before you try again|Saved the wiki page \/[^\n]{1,1000}|The wiki page \/[^\n]{1,1000} may have been saved — check the wiki before you try again)\.$/;
/** The name: displayName (≤ 200) or uniqueName (≤ 256, MAX_PERSON_LENGTH). */
const TRACE_ASSIGNED = /^(?:Assigned #\d+ to [^\n]{1,256}|Unassigned #\d+)\.$/;

/** Short form of a trace turn, or null if the turn is not a trace turn. */
export function compactTrace(turn: HistoryTurn): string | null {
  if (turn.role !== "assistant") return null;
  const content = turn.content.trim();
  const created = TRACE_CREATED.exec(content);
  if (created) return `Created #${created[1]}.`;
  // The client marks its lines, so they are recognized in the organization's language too (kept as written).
  if (turn.trace === true) return content;
  return [TRACE_FIELD, TRACE_TAG, TRACE_CHANGED, TRACE_ASSIGNED, TRACE_MOVED, TRACE_LINK, TRACE_MAYBE_CREATED, TRACE_MAYBE_SAVED, TRACE_CUSTOM, TRACE_PLAN, TRACE_REACH].some((re) =>
    re.test(content),
  )
    ? content
    : null;
}

/** Trace turns in short form; several in a row become a single line. */
function compressTraces(turns: readonly HistoryTurn[]): HistoryTurn[] {
  const out: HistoryTurn[] = [];
  let previousWasTrace = false;
  for (const turn of turns) {
    const trace = compactTrace(turn);
    const last = out[out.length - 1];
    if (trace !== null && previousWasTrace && last) {
      last.content = `${last.content} ${trace}`;
    } else {
      out.push(trace !== null ? { role: "assistant", content: trace } : turn);
    }
    previousWasTrace = trace !== null;
  }
  return out;
}

/** Index of the latest user turn (a normalized list always starts with user). */
function lastUserIndex(turns: readonly Turn[]): number {
  let i = turns.length - 1;
  while (i > 0 && turns[i].role !== "user") i--;
  return i;
}

function fits(turns: readonly Turn[], limits: HistoryLimits): boolean {
  const lastUser = lastUserIndex(turns);
  const olderChars = turns.slice(0, lastUser).reduce((n, t) => n + t.content.length, 0);
  return (
    turns.length <= limits.maxTurns &&
    olderChars <= limits.maxChars &&
    turns[lastUser].content.length <= MAX_FIELD_CHARS
  );
}

/** The latest turns that fit. The latest user turn is always included (truncated at
 * MAX_FIELD_CHARS), and the result always starts with a user turn. */
function keepTail(turns: readonly Turn[], limits: HistoryLimits): Turn[] {
  const lastUser = lastUserIndex(turns);
  const tail = turns.slice(lastUser).map((t) => ({ ...t }));
  tail[0].content = tail[0].content.slice(0, MAX_FIELD_CHARS);
  let count = tail.length;
  // Only the older history counts against the character cap (see HISTORY_MAX_CHARS).
  let chars = 0;
  let start = lastUser;
  while (start > 0) {
    const size = turns[start - 1].content.length;
    if (count + 1 > limits.maxTurns || chars + size > limits.maxChars) break;
    start--;
    count++;
    chars += size;
  }
  const kept = [...turns.slice(start, lastUser), ...tail];
  // A slice of an alternating list alternates; it just must not start with assistant.
  return kept[0].role === "assistant" ? kept.slice(1) : kept;
}

/**
 * The history window for the model. The user sees the whole chat; the model gets the
 * latest turns within the limits. A stopped question without an answer (interrupted user turn
 * followed by a new user turn) is always dropped. If the history does not fit: 1) trace turns
 * are compressed, 2) interrupted answers are dropped, 3) the oldest turns are dropped. The window
 * is always applied to the normalized list, so the alternation holds.
 */
export function windowHistory(input: readonly HistoryTurn[], limits: HistoryLimits): WindowedHistory {
  // A question that was stopped without an answer and is followed by a new question is dropped entirely —
  // otherwise the alternation merges them and the model answers both.
  const raw = input.filter(
    (t, i) => !(t.role === "user" && t.interrupted === true && input[i + 1]?.role === "user"),
  );
  const plain = normalizeTurns(raw);
  if (plain.length === 0 || fits(plain, limits)) return { turns: plain, truncated: false };

  const compressed = compressTraces(raw);
  const withTraces = normalizeTurns(compressed);
  if (fits(withTraces, limits)) return { turns: withTraces, truncated: true };

  const withoutInterrupted = normalizeTurns(compressed.filter((t) => !(t.role === "assistant" && t.interrupted === true)));
  if (fits(withoutInterrupted, limits)) return { turns: withoutInterrupted, truncated: true };

  return { turns: keepTail(withoutInterrupted, limits), truncated: true };
}

/**
 * The messages to the model: system prompt (with project context) + the history window,
 * with the context reminder and then the conversation note (conversation-note.ts) at the end of
 * the latest user turn — same turn, never a turn of its own and never in system.
 * Same path for the chat route and the eval.
 */
export function buildChatMessages(args: {
  systemPrompt: string;
  context: string;
  history: readonly HistoryTurn[];
  limits: HistoryLimits;
  /** Ready note from buildConversationNote ("" or missing = none). */
  conversationNote?: string;
}): { messages: ChatMessage[]; historyTurnsSent: number; truncated: boolean } {
  const { turns, truncated } = windowHistory(args.history, args.limits);
  const history: ChatMessage[] = turns.map((t) => ({ role: t.role, content: t.content }));
  const suffix = `${args.context ? CONTEXT_REMINDER : ""}${args.conversationNote ?? ""}`;
  if (suffix) {
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].role === "user") {
        history[i] = { ...history[i], content: `${history[i].content}${suffix}` };
        break;
      }
    }
  }
  return {
    // Project Context lives in the system message (system weighs more than user
    // and adds no extra user turn). The team's instructions are FOLLOWED, but cannot
    // grant more tool permissions or bypass the approval flow
    // (§4.2) — that boundary is in code.
    messages: [{ role: "system", content: withProjectContext(args.systemPrompt, args.context) }, ...history],
    historyTurnsSent: turns.length,
    truncated,
  };
}
