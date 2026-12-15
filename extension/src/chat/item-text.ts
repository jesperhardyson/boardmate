import { hideListCardRepeats, LIST_ITEM, words } from "./list-dedupe";

// The work item card shows the fields, the description, AC and repro steps; some models still list
// them after the marker despite the prompt rule (ITEM_CARD_RULE). Here such field lists and repeated
// sections are hidden in the display — the text in the history is untouched.

/** "[item:<id>]" alone on a line (like markdown.tsx ITEM_LINE). */
const ITEM_LINE = /^\s*\[item:(\d{1,9})\]\s*$/;
/** A line like "**Title:** X", "- State: New" or "* Iteration: P", with one of the card's fields. */
const FIELD_LINE =
  /^\s*(?:[-*•]\s+)?(?:\*\*)?(?:title|type|state|status|iteration|sprint|area|assigned to|assignee|priority|created|changed|parent|tags|description|acceptance criteria|repro steps)(?:\*\*)?\s*:(?:\*\*)?\s*\S.*$/i;
const FENCE = /^\s*(```|~~~)/;

/**
 * Hides field lists (at least two lines in a row) that come after a work item card for
 * a work item in `cards`. A single line is left (it can be a sentence), as are
 * lists before the card, in answers without a card and inside code blocks.
 */
export function hideCardFieldLists(text: string, cards: Pick<ReadonlySet<number>, "has">): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let afterCard = false;
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE.test(line)) inFence = !inFence;
    if (!inFence) {
      const item = ITEM_LINE.exec(line);
      if (item && cards.has(Number(item[1]))) afterCard = true;
      if (afterCard && FIELD_LINE.test(line)) {
        let end = i;
        while (end + 1 < lines.length && FIELD_LINE.test(lines[end + 1])) end++;
        if (end > i) {
          i = end;
          continue;
        }
      }
    }
    out.push(line);
  }
  return out.join("\n");
}

/** A line that starts one of the card's text sections: "**Description:** …", "Acceptance criteria:", "### Repro steps". */
const TEXT_LABEL =
  /^\s*(?:[-*•]\s+|#{1,6}\s+)?(?:\*\*|__|[*_])?(description|acceptance criteria|repro steps)(?:\*\*|__|[*_])?(?:\s*:(?:\*\*|__|[*_])?|\s*$)(.*)$/i;
const FIELDS = { description: "description", "acceptance criteria": "acceptanceCriteria", "repro steps": "reproSteps" } as const;
/** Share of the section's words that must be in the card's text to count as a repeat. */
const OVERLAP = 0.8;

const share = (part: string[], whole: Set<string>): number => part.filter((w) => whole.has(w)).length / part.length;

/** Does the section repeat the card's text? Almost all its words are in the card; if the card's text is truncated it's enough that
 * the section covers what the card shows. `partial`: the section is streaming, so a half-written last word doesn't count. */
function repeatsText(body: string, card: Record<string, unknown>, field: string, partial: boolean): boolean {
  const own = card[field];
  if (typeof own !== "string" || !own) return false;
  const said = words(body);
  if (partial && /[\p{L}\p{N}]$/u.test(body)) said.pop();
  if (said.length === 0) return partial;
  const shown = words(own);
  if (share(said, new Set(shown)) >= OVERLAP) return true;
  return card[`${field}Truncated`] === true && !partial && share(shown, new Set(said)) >= OVERLAP;
}

/**
 * Hides sections after a work item card that repeat the card's description, acceptance criteria or repro steps
 * (the label line with the text after it, or with a list under it, possibly after a blank line). Sections with new
 * content, before the card, for a field the card doesn't show and in code blocks stay. `complete` false: the answer
 * is streaming, and a started section at the end is judged as the start of a repeat.
 */
export function hideCardTextRepeats(text: string, items: ReadonlyMap<number, unknown>, complete: boolean): string {
  const lines = text.split("\n");
  const out: string[] = [];
  // The card data is read carefully here (only the string fields are compared); the card's chunk checks it fully.
  let card: Record<string, unknown> | null = null;
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE.test(line)) inFence = !inFence;
    const item = inFence ? null : ITEM_LINE.exec(line);
    if (item) card = (items.get(Number(item[1])) as Record<string, unknown> | undefined) ?? null;
    const label = card && !inFence ? TEXT_LABEL.exec(line) : null;
    if (label && card) {
      // The section: the rest of the label line and the lines under it up to a blank line, a new label, a marker or
      // a code block. A blank line is only skipped before a list that the section starts or continues with.
      const body = [label[2]];
      /** ends[n]: the line after the section's first n parts. */
      const ends = [i, i + 1];
      let end = i + 1;
      let listed = false;
      while (end < lines.length) {
        let next = end;
        while (next < lines.length && lines[next].trim() === "") next++;
        if (next === lines.length || TEXT_LABEL.test(lines[next]) || ITEM_LINE.test(lines[next]) || FENCE.test(lines[next])) break;
        const isList = LIST_ITEM.test(lines[next]);
        if (next > end && !(isList && (listed || body.join("").trim() === ""))) break;
        listed ||= isList;
        body.push(lines[next]);
        end = next + 1;
        ends.push(end);
      }
      // Lines at the end with new content ("Done.") stay; not list items, and not when the card's text is truncated
      // (then the section can continue with what the card doesn't show).
      const field = FIELDS[label[1].toLowerCase().replace(/\s+/g, " ") as keyof typeof FIELDS];
      const live = (n: number) => !complete && ends[n] === lines.length;
      let n = body.length;
      while (n > 1 && card[`${field}Truncated`] !== true && !LIST_ITEM.test(body[n - 1]) && !repeatsText(body[n - 1], card, field, live(n))) n--;
      if (repeatsText(body.slice(0, n).join("\n"), card, field, live(n))) {
        i = ends[n] - 1;
        continue;
      }
    }
    out.push(line);
  }
  return out.join("\n");
}

/** A line in a Given/When/Then criterion (the key, without the list marker). */
const CRITERION = /^(?:given|when|then|and) /;
/** The line's words without the list marker (like blockKey in shared/proposal-blocks, without pulling it into this chunk). */
const lineKey = (s: string): string => words(LIST_ITEM.exec(s)?.[1] ?? s).join(" ");

/**
 * Hides lines that repeat a field suggestion's new value (`values`, the proposal card shows it): items and
 * Given/When/Then lines whose words are almost all in the suggestion, and lines that are exactly one of the suggestion's lines.
 * If a whole list is hidden, the line before it also disappears if it ends with a colon ("…the following error cases:"). Values
 * with fewer than three words on a line (title, tag, person) aren't compared; ordinary sentences and code blocks stay.
 * `complete` false: the answer is streaming, and a started item that could become a repeat is hidden.
 */
export function hideProposalRepeats(text: string, values: readonly string[], complete: boolean): string {
  const shown = values.flatMap((v) => v.split("\n")).map(lineKey).filter((k) => k.split(" ").length >= 3);
  if (shown.length === 0) return text;
  const keys = new Set(shown);
  const vocab = new Set(shown.flatMap((k) => k.split(" ")));
  const lines = text.split("\n");
  const repeats = (i: number): boolean => {
    const key = lineKey(lines[i]);
    if (!key) return false;
    if (keys.has(key)) return true;
    const item = LIST_ITEM.test(lines[i]);
    if (!item && !CRITERION.test(key)) return false;
    const said = key.split(" ");
    const open = !complete && i === lines.length - 1;
    if (open && /[\p{L}\p{N}]$/u.test(lines[i])) said.pop();
    if (said.length >= 3) return share(said, vocab) >= OVERLAP;
    return open && item && said.every((w) => vocab.has(w));
  };
  const out: string[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (FENCE.test(lines[i])) inFence = !inFence;
    if (inFence || !LIST_ITEM.test(lines[i])) {
      if (inFence || !repeats(i)) out.push(lines[i]);
      continue;
    }
    // A list (blank lines between the items belong to it): the items that repeat the suggestion are hidden.
    const kept: string[] = [];
    let all = true;
    for (; i < lines.length && (LIST_ITEM.test(lines[i]) || (lines[i].trim() === "" && LIST_ITEM.test(lines[i + 1] ?? ""))); i++) {
      if (lines[i].trim() === "" ? kept.length > 0 : !repeats(i)) {
        if (lines[i].trim()) all = false;
        kept.push(lines[i]);
      }
    }
    i--;
    if (all) {
      let j = out.length - 1;
      while (j >= 0 && out[j].trim() === "") j--;
      if (j >= 0 && /:[*_\s]*$/.test(out[j])) out.splice(j, 1);
    }
    out.push(...kept);
  }
  return out.join("\n");
}

/** The hub's hiding in the display (lazy chunk): lines that repeat the answer's field suggestions (`proposals`), sections and
 * field lists that repeat a work item card (`items`: card data per id) and lists that repeat a list card.
 * `complete` false while the answer is streaming. */
export function hideCardRepeats(
  text: string,
  items: ReadonlyMap<number, unknown>,
  cards: ReadonlyMap<string, { raw: unknown }>,
  complete: boolean,
  proposals: readonly { newValue: string }[] = [],
): string {
  if (proposals.length) text = hideProposalRepeats(text, proposals.map((p) => p.newValue), complete);
  return hideListCardRepeats(items.size > 0 ? hideCardFieldLists(hideCardTextRepeats(text, items, complete), items) : text, cards, complete);
}
