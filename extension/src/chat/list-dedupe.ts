import { checkCodeCard } from "@boardmate/shared/src/code";

// The list card shows the work items; some models still list them after the marker despite
// the prompt rule (LIST_CARD_RULE). Here, list items that only repeat the card's rows are hidden in
// the display — the text in the history is untouched.

/** "[card:<key>]" alone on a line (like markdown.tsx CARD_LINE). */
const CARD_LINE = /^\s*\[card:(k[0-9a-z]{6})\]\s*$/;
const FENCE = /^\s*(```|~~~)/;
/** An item in a bulleted or numbered list (like markdown.tsx BULLET/ORDERED). */
export const LIST_ITEM = /^[ \t]*(?:[-*]|\d{1,9}[.)])[ \t]+(.*)$/s;
/** "#<id>" like markdown.tsx matchRef: no word character (or "&") before or after. */
const REF = /(^|[^\p{L}\p{N}_&])#(\d{1,9})(?![\p{L}\p{N}_])/gu;
/** A half-written "#<id>" at the end of the line while streaming. */
const REF_TAIL = /(?:^|[^\p{L}\p{N}_&])#(\d{0,9})$/u;
const WORD = /[\p{L}\p{N}]+/gu;
/** Words that are only labels for the card's fields ("State: New", "assigned to Kim"). */
export const FILLER: ReadonlySet<string> = new Set(["status", "state", "type", "title", "assigned", "assignee", "to", "owner", "none", "unassigned", "work", "item"]);

export const words = (s: string): string[] => s.toLowerCase().match(WORD) ?? [];

/** Words per work item from the list cards the answer placed with a marker (and that can be shown). */
function cardWords(lines: string[], cards: ReadonlyMap<string, { raw: unknown }>): Map<number, Set<string>> {
  const rows = new Map<number, Set<string>>();
  let inFence = false;
  for (const line of lines) {
    if (FENCE.test(line)) inFence = !inFence;
    const key = inFence ? undefined : CARD_LINE.exec(line)?.[1];
    const card = key === undefined ? null : checkCodeCard(cards.get(key)?.raw);
    if (card?.kind !== "wi-list") continue;
    for (const r of card.items) rows.set(r.id, new Set(words(`${r.title} ${r.type} ${r.state} ${r.assignedTo ?? ""}`)));
  }
  return rows;
}

/** Does the item only repeat the card's rows? It must mention at least one work item, only work items in the card, and otherwise
 * only their title, type, state, assignee and labels. `partial`: the line is still streaming, so a
 * half-written last word or #id is enough as the start of one. */
function repeatsCard(body: string, rows: Map<number, Set<string>>, partial: boolean): boolean {
  let pending = false;
  if (partial) {
    const tail = REF_TAIL.exec(body);
    if (tail && [...rows.keys()].some((id) => String(id).startsWith(tail[1]))) {
      pending = true;
      body = body.slice(0, body.length - tail[1].length - 1);
    }
  }
  const allowed = new Set(FILLER);
  let ids = 0;
  for (const m of body.matchAll(REF)) {
    const row = rows.get(Number(m[2]));
    if (!row) return false;
    ids++;
    for (const w of row) allowed.add(w);
  }
  const rest = words(body.replace(REF, "$1"));
  // An incomplete last word (no delimiter after it) is enough as the start of an allowed word.
  const open = partial && !pending && /[\p{L}\p{N}]$/u.test(body) ? rest.pop() : undefined;
  if (rest.some((w) => !allowed.has(w))) return false;
  if (open !== undefined && ![...allowed].some((w) => w.startsWith(open))) return false;
  return ids > 0 || (partial && (pending || (rest.length === 0 && open === undefined)));
}

/**
 * Hides list items that only repeat work items in a list card the answer shows (the marker on its own line and
 * the card known and valid). If a whole list is hidden, the line before it also disappears if it ends with a colon
 * ("Here are your open work items:"). Items with more content, continuation lines or a work item outside
 * the card stay, as does everything in code blocks. `complete` false: the answer is streaming, and the last line is judged
 * as the start of a line.
 */
export function hideListCardRepeats(text: string, cards: ReadonlyMap<string, { raw: unknown }>, complete: boolean): string {
  if (!text.includes("[card:")) return text;
  const lines = text.split("\n");
  const rows = cardWords(lines, cards);
  if (rows.size === 0) return text;

  const out: string[] = [];
  let inFence = false;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (FENCE.test(line)) inFence = !inFence;
    if (inFence || !LIST_ITEM.test(line)) {
      out.push(line);
      i++;
      continue;
    }
    // A list: items with any continuation lines, and blank lines between the items.
    const kept: string[] = [];
    let gap: string[] = [];
    let all = true;
    for (;;) {
      const start = i++;
      while (i < lines.length && /^[ \t]+\S/.test(lines[i]) && !LIST_ITEM.test(lines[i]) && !FENCE.test(lines[i])) i++;
      const item = lines.slice(start, i);
      if (item.length > 1 || !repeatsCard(LIST_ITEM.exec(item[0])![1], rows, !complete && i === lines.length)) {
        all = false;
        if (kept.length) kept.push(...gap);
        kept.push(...item);
      }
      let next = i;
      while (next < lines.length && lines[next].trim() === "") next++;
      if (next === lines.length || !LIST_ITEM.test(lines[next])) break;
      gap = lines.slice(i, next);
      i = next;
    }
    if (all) {
      let j = out.length - 1;
      while (j >= 0 && out[j].trim() === "") j--;
      if (j >= 0 && /:[*_\s]*$/.test(out[j]) && !CARD_LINE.test(out[j])) out.splice(j, 1);
    }
    out.push(...kept);
  }
  return out.join("\n");
}
