// An addition (append) to an html field must not repeat what is already in the field: the model sometimes rewrites an
// existing criterion among the new ones. Here such blocks are removed from the addition when the engine builds the suggestion
// (prepareHtmlFieldText in html-markdown.ts, against the field's value at that time). Plain text in, plain text out, without an HTML parser, so
// the same function can be used in the client (e.g. when writing) when the hub's budget allows. Imported by path.

/** A bullet (-, *, •, 1. or 1)) or a heading (#) at the start of the line. */
const MARKER = /^\s*(?:[-*•]|\d{1,9}[.)]|#{1,6})\s+/;
const ITEM = /^\s*(?:[-*•]|\d{1,9}[.)])\s/;
/** Keys (words followed by a space) that start and continue a Given/When/Then criterion, respectively. */
const GIVEN = /^given /;
const STEP = /^(?:when|then|and|but) /;

/** Comparison key for a block: without list and heading markers, lowercase, only words and numbers with a space between
 * (whitespace, markdown and punctuation do not matter). */
export function blockKey(text: string): string {
  return (text.replace(MARKER, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
}

/** The lines `from`–`to` (excluding `to`); `keys` one per line in a Given/When/Then criterion, otherwise one. */
interface Block {
  from: number;
  to: number;
  keys: string[];
  /** An introduction ("Error cases:") or heading: no content of its own. */
  lead: boolean;
}

/** A bullet with its indented continuation lines, otherwise one line per block (empty lines are skipped). A
 * Given/When/Then criterion on several lines is one block. */
function blocks(lines: string[]): Block[] {
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    let to = i + 1;
    if (ITEM.test(lines[i])) while (/^\s+\S/.test(lines[to] ?? "")) to++;
    const text = lines.slice(i, to).join(" ");
    const key = blockKey(text);
    const lead = !key || /^\s*#|:[*_\s]*$/.test(text);
    const last = out[out.length - 1];
    if (last && !last.lead && !lead && GIVEN.test(last.keys[0] + " ") && STEP.test(key + " ")) {
      last.keys.push(key);
      last.to = to;
    } else out.push({ from: i, to, keys: [key], lead });
    i = to - 1;
  }
  return out;
}

/**
 * Removes the blocks in `addition` (markdown text, an addition) that already exist in `current` (the field's current content
 * as text, one line per block, e.g. htmlToText or htmlToMarkdown of the field's HTML). A block is a bullet with
 * continuation lines, a line, or a Given/When/Then criterion on several lines; it is a duplicate when its key
 * (`blockKey`) exists in the field, and for a criterion when the whole criterion exists (on one or several lines). A new criterion
 * made of lines that each exist in different existing criteria is new. An introduction or heading disappears only together with
 * everything under it. `nothingNew`: no content remained.
 */
export function dropExistingBlocks(addition: string, current: string): { text: string; removed: number; nothingNew: boolean } {
  const known = new Set(blocks(current.split("\n")).flatMap((b) => [...b.keys, b.keys.join(" ")]));
  known.delete("");
  const lines = addition.split("\n");
  const keep = lines.map(() => true);
  let removed = 0;
  let content = 0;
  let lead: Block | undefined;
  /** The blocks under the introduction: 0 none, 1 only removed, 2 something remains. */
  let under = 0;
  const closeLead = () => lead && under === 1 && keep.fill(false, lead.from, lead.to);
  for (const b of blocks(lines)) {
    if (b.lead) {
      closeLead();
      lead = b;
      under = 0;
    } else if (known.has(b.keys.join(" "))) {
      removed++;
      under ||= 1;
      keep.fill(false, b.from, b.to);
    } else {
      content++;
      under = 2;
    }
  }
  closeLead();
  if (!content) return { text: "", removed, nothingNew: true };
  if (!removed) return { text: addition, removed, nothingNew: false };
  const text = lines
    .filter((_, i) => keep[i])
    .join("\n")
    .replace(/\n(?:[ \t]*\n){2,}/g, "\n\n")
    .trim();
  return { text, removed, nothingNew: false };
}
