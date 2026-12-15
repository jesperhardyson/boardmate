// The grounding check: the work item ids an answer may mention. A model sometimes invents ids (or takes them from
// another project) and the client then shows a chip or card for whatever that id is in the organization. The chat
// loop collects the ids that are grounded in the current request — returned by a tool in this request, written by
// the user in the conversation, or in the conversation note's recent work items (the client only lists ids it got
// from tool results, so an earlier assistant turn's grounded ids come back that way; assistant text in the history
// is never trusted on its own). No extra ADO reads.

/** "#<id>" as the client's markdown reads it (no word character or "&" before, none after), and "[item:<id>]". */
const REF = /(?<![\p{L}\p{N}_&])#(\d{1,9})(?![\p{L}\p{N}_])|\[item:(\d{1,9})\]/gu;
const WORD_CHAR = /[\p{L}\p{N}_]/u;
/** Keys whose numbers are work item ids in tool arguments and results (id, ids, parentId, workItemIds …). */
const ID_KEY = /^(?:id|ids|\w*Ids?)$/;
/** For a result that is not valid JSON (cut): the same keys with a plain number. */
const ID_FIELD = /"(?:id|ids|\w*Ids?)"\s*:\s*\[?\s*(\d{1,9})/g;

/** The ids an answer mentions (#id and [item:id]), in order, unique. */
export function mentionedIds(text: string): number[] {
  const ids = new Set<number>();
  for (const m of text.matchAll(REF)) ids.add(Number(m[1] ?? m[2]));
  return [...ids];
}

function walk(value: unknown, key: string, out: Set<number>): void {
  if (Array.isArray(value)) {
    for (const v of value) walk(v, key, out);
  } else if (typeof value === "number") {
    if (ID_KEY.test(key) && Number.isSafeInteger(value) && value > 0) out.add(value);
  } else if (typeof value === "string") {
    for (const id of mentionedIds(value)) out.add(id);
  } else if (typeof value === "object" && value !== null) {
    for (const [k, v] of Object.entries(value)) walk(v, k, out);
  }
}

/**
 * The ids a successful tool call grounds: its refs, the ids in its arguments (e.g. the target of a suggestion,
 * which the tool has checked in the project) and the ids in its result (items, parentId, "#12" in a text).
 * A few non-work-item numbers (comment ids) may come along; that only makes the check a little more lenient.
 */
export function idsFromToolCall(argumentsJson: string, content: string, refIds: readonly number[]): Set<number> {
  const out = new Set<number>(refIds);
  for (const raw of [argumentsJson, content]) {
    try {
      walk(JSON.parse(raw), "", out);
    } catch {
      for (const m of raw.matchAll(ID_FIELD)) out.add(Number(m[1]));
      for (const id of mentionedIds(raw)) out.add(id);
    }
  }
  return out;
}

/** The ids the incoming conversation grounds: the user's turns (#id and mention chips, and the conversation note). */
export function idsFromConversation(messages: readonly { role: string; content: string }[]): Set<number> {
  const out = new Set<number>();
  for (const m of messages) if (m.role === "user") for (const id of mentionedIds(m.content)) out.add(id);
  return out;
}

/** The corrective turn when the answer mentions ids no tool returned (user role, like the safety net's note). */
export function groundingNote(ids: readonly number[]): string {
  const list = ids.slice(0, 10).join(", ");
  return (
    `Your previous answer mentions work item ids that no tool returned in this conversation (${list}). Never make up ` +
    "an id: find the work items with search_work_items or get_work_item and use only the ids they return, or answer " +
    "without those ids."
  );
}

export interface GroundingFilter {
  /** The next piece of streamed text; gives what should be shown now (a possible "#12" at the end is held). */
  push(text: string): string;
  /** The end of a round: gives held text. The next round starts as if at the start of a line. */
  end(): string;
}

/**
 * Strips the # from ids that are not grounded when they are streamed ("#11" → "11", "[item:11]" → "11"), so the
 * client never shows a chip or a card for them. The deltas are streamed before the round ends, so this is the
 * only place where the engine can keep such a chip off the screen. `allowed` is asked
 * when a reference is complete (the grounded set grows during the request).
 */
export function createGroundingFilter(allowed: (id: number) => boolean): GroundingFilter {
  let buf = "";
  let prev: string | undefined;
  const ITEM = "[item:";

  const decide = (out: string[], next: string | undefined): void => {
    // buf is "#<digits>" or "[item:<digits>]" here, or a prefix that turned out not to be a reference.
    const hash = /^#(\d{1,9})$/.exec(buf);
    const item = /^\[item:(\d{1,9})\]$/.exec(buf);
    const id = hash && !(next !== undefined && WORD_CHAR.test(next)) ? Number(hash[1]) : item ? Number(item[1]) : null;
    out.push(id !== null && !allowed(id) ? String(id) : buf);
    prev = buf[buf.length - 1];
    buf = "";
  };

  function push(text: string): string {
    const out: string[] = [];
    for (const ch of text) {
      if (buf.startsWith("#")) {
        if (/\d/.test(ch) && buf.length <= 9) {
          buf += ch;
          continue;
        }
        decide(out, ch);
      } else if (buf.startsWith("[")) {
        const digits = buf.length > ITEM.length;
        if (buf.length < ITEM.length ? ch === ITEM[buf.length] : /\d/.test(ch) && buf.length < ITEM.length + 9) {
          buf += ch;
          continue;
        }
        if (ch === "]" && digits) {
          buf += ch;
          decide(out, undefined);
          continue;
        }
        out.push(buf);
        prev = buf[buf.length - 1];
        buf = "";
      }
      if (ch === "#" && prev !== "&" && !(prev !== undefined && WORD_CHAR.test(prev))) {
        buf = ch;
      } else if (ch === "[") {
        buf = ch;
      } else {
        out.push(ch);
        prev = ch;
      }
    }
    return out.join("");
  }

  function end(): string {
    const out: string[] = [];
    if (buf) decide(out, undefined);
    prev = undefined;
    return out.join("");
  }

  return { push, end };
}
