import { SOURCE_MARKER } from "./source-marker";
import type { ReactNode } from "react";
import type { PathRef } from "@boardmate/shared";
import { codeLang } from "./code-lang";
// Code blocks come with the renderer (which is lazy everywhere): a chunk of their own cost more in gzip overhead
// than it saved (bundle slimming 2026-10-27: hub and sidebar totals −0.6 KB, the hub's initial script −0.2 KB).
import { CodeBlock } from "./CodeBlock";

/*
 * Safe, hand-written markdown renderer for the assistant's answers.
 *
 * The model's text is untrusted: we only build elements (never innerHTML), no
 * HTML is parsed (not in the code blocks' coloring either, see CodeBlock) and a markdown link [text](target) shows as only its text (the target
 * is discarded and never used; a #id in the text becomes a chip). The link types are "#<id>" (to
 * the caller's renderRef), exact occurrences of KNOWN iteration/
 * area paths from tool results (to renderPath) and source keys
 * "[source:<key>]" (also "[Source: <key>]"; to renderSource, which gives null for an unknown key → the marker is hidden),
 * "[item:<id>]" (to renderItem; null → a regular ref via renderRef)
 * — model text can never create an arbitrary link.
 *
 * The parsing is linear: blocks are split line by line with anchored, simple regexes, and
 * the inline part is a scanner that looks for closers with indexOf. A failed
 * closer search is cached per marker so that pathological input ("*a *a *a …")
 * doesn't become quadratic. The links' brackets and parentheses are paired in
 * a single pass with a stack per inline call. Nesting is limited (bold →
 * italic, links at most MAX_LINK_DEPTH levels), never recursive to arbitrary
 * depth.
 */

import type { PathIndex } from "./path-index";
export { buildPathIndex, type PathIndex } from "./path-index";

export interface MarkdownProps {
  text: string;
  /** Renders a #id reference; the caller decides link/chip. */
  renderRef: (id: number, key: string) => ReactNode;
  /** Known paths; without paths/renderPath no paths are linked. */
  paths?: PathIndex;
  renderPath?: (ref: PathRef, key: string) => ReactNode;
  /** Renders "[source:<key>]" (only in the assistant's answers; the key in lowercase); null → the marker is hidden. */
  renderSource?: (sourceKey: string, key: string) => ReactNode;
  /** Renders "[item:<id>]" (only in the assistant's answers): block = the marker is alone on
   * a line (the work item card), otherwise inline. null → #id via renderRef. */
  renderItem?: (id: number, block: boolean, key: string) => ReactNode;
  /** Renders "[card:<key>]" alone on a line (the code card, only in the assistant's answers). null → nothing.
   * In the middle of a sentence the marker is removed; the card is then shown after the answer. */
  renderCard?: (cardKey: string, key: string) => ReactNode;
  /** Renders a list (2+ items) in which every item is only a work item reference, optionally followed by a note
   * ("- #54", "- **#55** — waiting on design"): `rest` is the item's text after the #id, `fallback` the list as bullets.
   * Only in the assistant's answers; while streaming, a list at the end of the text stays bullets. */
  renderRefList?: (entries: RefListEntry[], fallback: ReactNode, key: string) => ReactNode;
  /** The answer is finished: even an unclosed code block counts as done and gets
   * a copy button. Otherwise an unclosed fence is assumed to still be streaming. */
  complete?: boolean;
}

type RenderRef = MarkdownProps["renderRef"];

export interface RefListEntry {
  id: number;
  rest: string;
}

/** The path's boundaries: no word character or backslash directly before or after
 * (punctuation like "." ")" "," after is fine). */
function isPathEdge(ch: string | undefined): boolean {
  return ch !== "\\" && !isWordChar(ch);
}

/** The longest known path that starts exactly at text[i], otherwise null. */
function matchPath(text: string, i: number, index: PathIndex | undefined): PathRef | null {
  if (!index || !isPathEdge(text[i - 1])) return null;
  const candidates = index.get(text[i]);
  if (!candidates) return null;
  for (const p of candidates) {
    if (text.startsWith(p.path, i) && isPathEdge(text[i + p.path.length])) return p;
  }
  return null;
}

/** Shared key counter for a render, so all elements get unique keys.
 * An element's key must always be taken BEFORE its children are built: otherwise
 * the key moves when a child is added, and the streaming block is remounted
 * (selection and hover are lost). */
interface Ctx {
  renderRef: RenderRef;
  paths?: PathIndex;
  renderPath?: MarkdownProps["renderPath"];
  renderSource?: MarkdownProps["renderSource"];
  renderItem?: MarkdownProps["renderItem"];
  renderCard?: MarkdownProps["renderCard"];
  renderRefList?: MarkdownProps["renderRefList"];
  complete?: boolean;
  n: number;
}

function nextKey(ctx: Ctx): string {
  return `md${ctx.n++}`;
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;
/** Cap on ID length — longer digit strings aren't work item IDs. */
const MAX_ID_DIGITS = 9;

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && WORD_CHAR.test(ch);
}

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "0" && ch <= "9";
}

function isSpace(ch: string | undefined): boolean {
  return ch === undefined || ch === " " || ch === "\t";
}

/**
 * If text[i] starts a valid "#<id>": return the index after the digits, otherwise -1.
 * Requires that the preceding and following characters aren't word characters. "&" before
 * counts as a word character, so HTML entities like "&#106;" don't become refs.
 */
function matchRef(text: string, i: number): number {
  if (text[i] !== "#" || text[i - 1] === "&" || isWordChar(text[i - 1])) return -1;
  let j = i + 1;
  while (isDigit(text[j])) j++;
  const digits = j - i - 1;
  if (digits === 0 || digits > MAX_ID_DIGITS || isWordChar(text[j])) return -1;
  return j;
}

/** "[source:<key>]" at the exact index (sticky), case-insensitive and with an optional space after
 * the colon ("[Source: s1…]"): the key is short, so each attempt reads at most about eighty characters and
 * the scan stays linear. */
const SOURCE = new RegExp(SOURCE_MARKER, "iy");
/** "[item:<id>]" at the exact index (sticky), the ID as for #id (at most MAX_ID_DIGITS digits). */
const ITEM = new RegExp(`\\[item:(\\d{1,${MAX_ID_DIGITS}})\\]`, "y");
/** A line that is only the marker: the work item card as its own block. */
const ITEM_LINE = new RegExp(`^\\s*\\[item:(\\d{1,${MAX_ID_DIGITS}})\\]\\s*$`);

/** "[card:<key>]" at the exact index (sticky) and as its own line (the code card). */
const CARD = /\[card:k[0-9a-z]{6}\]/y;
const CARD_LINE = /^\s*\[card:(k[0-9a-z]{6})\]\s*$/;

/** The work item via renderItem, otherwise as a regular ref. */
function itemNode(ctx: Ctx, id: number, block: boolean): ReactNode {
  const key = nextKey(ctx);
  return ctx.renderItem!(id, block, key) ?? ctx.renderRef(id, key);
}

interface InlineOpts {
  /** Allow **bold** (off inside bold, so the nesting is limited). */
  bold: boolean;
  /** Allow italic with * or _ (off inside italic). */
  italic: boolean;
  /** How many link levels may be parsed (0 = link syntax is text). */
  links: number;
}

/** Links in link text are parsed this deep; deeper levels are stripped to just
 * text with stripLinks (the targets are discarded there too). Each level pairs its own
 * text once, so the cap keeps the work linear. */
const MAX_LINK_DEPTH = 2;

/** Removes all link syntax — "[" and "](target)" — at all levels at once and
 * keeps only the link texts. Linear: each removed span is marked in a
 * difference array, and the string is built in one pass. */
function stripLinks(text: string): string {
  if (!text.includes("](")) return text;
  const brackets = matchPairs(text, "[", "]");
  const parens = matchPairs(text, "(", ")");
  const removed = new Int32Array(text.length + 1);
  const mark = (from: number, to: number) => {
    removed[from]++;
    removed[to + 1]--;
  };
  for (let i = 0; i < text.length; i++) {
    const close = brackets[i];
    if (text[i] !== "[" || close === -1 || text[close + 1] !== "(") continue;
    const end = parens[close + 1];
    if (end === -1) continue;
    mark(i, i);
    mark(close, end);
  }
  let out = "";
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    depth += removed[i];
    if (depth === 0) out += text[i];
  }
  return out;
}

/** Pairs openers and closers (e.g. "[" and "]") in a linear pass with a
 * stack: pairs[i] = index of the partner of the opener at i, otherwise -1. */
function matchPairs(text: string, open: string, close: string): Int32Array {
  const pairs = new Int32Array(text.length).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === open) stack.push(i);
    else if (text[i] === close && stack.length > 0) pairs[stack.pop()!] = i;
  }
  return pairs;
}

/** Is text[j] a valid italic closer for the marker m? Independent of the opener,
 * so a failed search can be cached. */
function isItalicCloser(text: string, j: number, m: string): boolean {
  if (text[j] !== m || isSpace(text[j - 1])) return false;
  if (m === "*") return text[j - 1] !== "*" && text[j + 1] !== "*";
  return !isWordChar(text[j + 1]);
}

function renderInline(text: string, ctx: Ctx, opts: InlineOpts): ReactNode[] {
  const out: ReactNode[] = [];
  let buf = "";
  // From which index a search for each closer has already failed.
  const noCloserFrom: Record<string, number> = {};

  const flush = () => {
    if (buf) out.push(buf);
    buf = "";
  };

  /** Looks for the next closer from `from`; -1 if none. */
  const findCloser = (marker: string, from: number, valid: (j: number) => boolean): number => {
    const failed = noCloserFrom[marker];
    if (failed !== undefined && from >= failed) return -1;
    let j = text.indexOf(marker, from);
    while (j !== -1 && !valid(j)) j = text.indexOf(marker, j + 1);
    if (j === -1) noCloserFrom[marker] = Math.min(failed ?? from, from);
    return j;
  };

  const pathIndex = ctx.renderPath ? ctx.paths : undefined;
  // Only when the text can contain a link (most lines don't).
  const linkable = opts.links > 0 && text.includes("](");
  const brackets = linkable ? matchPairs(text, "[", "]") : null;
  const parens = linkable ? matchPairs(text, "(", ")") : null;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    // Known path first (before italic/bold, so e.g. "_" in the path doesn't
    // open italic). Never in code: code spans are skipped below, code blocks
    // never reach renderInline.
    const path = ch === "`" ? null : matchPath(text, i, pathIndex);
    if (path) {
      flush();
      out.push(ctx.renderPath!(path, nextKey(ctx)));
      i += path.path.length;
      continue;
    }

    if (ch === "`") {
      // Code span: a run of k backticks is closed by the next run of exactly k.
      let k = 1;
      while (text[i + k] === "`") k++;
      const fence = "`".repeat(k);
      const end = findCloser(fence, i + k, (j) => text[j - 1] !== "`" && text[j + k] !== "`");
      if (end > i + k) {
        flush();
        out.push(<code key={nextKey(ctx)}>{text.slice(i + k, end)}</code>);
        i = end + k;
      } else {
        // No closer: the whole run is text (not k-1 new openers).
        buf += fence;
        i += k;
      }
      continue;
    } else if (ch === "#") {
      const end = matchRef(text, i);
      if (end !== -1) {
        flush();
        out.push(ctx.renderRef(Number(text.slice(i + 1, end)), nextKey(ctx)));
        i = end;
        continue;
      }
    } else if (opts.bold && ch === "*" && text[i + 1] === "*" && !isSpace(text[i + 2])) {
      const end = findCloser("**", i + 3, (j) => !isSpace(text[j - 1]));
      if (end !== -1) {
        flush();
        const key = nextKey(ctx);
        out.push(
          <strong key={key}>
            {renderInline(text.slice(i + 2, end), ctx, { ...opts, bold: false })}
          </strong>,
        );
        i = end + 2;
        continue;
      }
      // No closer: both asterisks are text (not an italic opener).
      buf += "**";
      i += 2;
      continue;
    } else if (
      opts.italic &&
      (ch === "*" || ch === "_") &&
      !isSpace(text[i + 1]) &&
      text[i + 1] !== ch &&
      !(ch === "_" && isWordChar(text[i - 1]))
    ) {
      const end = findCloser(ch, i + 1, (j) => isItalicCloser(text, j, ch));
      if (end !== -1) {
        flush();
        const key = nextKey(ctx);
        out.push(
          <em key={key}>
            {renderInline(text.slice(i + 1, end), ctx, { ...opts, italic: false })}
          </em>,
        );
        i = end + 1;
        continue;
      }
    } else if (ch === "[") {
      CARD.lastIndex = i;
      const card = ctx.renderCard ? CARD.exec(text) : null;
      if (card) {
        i += card[0].length;
        continue;
      }
      ITEM.lastIndex = i;
      const item = ctx.renderItem ? ITEM.exec(text) : null;
      if (item) {
        flush();
        out.push(itemNode(ctx, Number(item[1]), false));
        i += item[0].length;
        continue;
      }
      SOURCE.lastIndex = i;
      const src = ctx.renderSource ? SOURCE.exec(text) : null;
      if (src) {
        // null (unknown key): the marker is hidden instead of shown raw.
        flush();
        out.push(ctx.renderSource!(src[1]!.toLowerCase(), nextKey(ctx)));
        i += src[0].length;
        // [source:k](target): the target is discarded, as for other links.
        if (parens && text[i] === "(" && parens[i] !== -1) i = parens[i] + 1;
        continue;
      }
      // [text](target): only the text is rendered (inline, so #id becomes a chip);
      // the target — between paired parentheses right after "]" — is discarded.
      const close = brackets ? brackets[i] : -1;
      const end = close !== -1 && text[close + 1] === "(" ? parens![close + 1] : -1;
      if (end !== -1) {
        flush();
        const inner = text.slice(i + 1, close);
        const links = opts.links - 1;
        // Last level: deeper links are stripped to text instead of shown raw.
        out.push(...renderInline(links === 0 ? stripLinks(inner) : inner, ctx, { ...opts, links }));
        i = end + 1;
        continue;
      }
    }

    buf += ch;
    i++;
  }
  flush();
  return out;
}

// An opening fence may have an info string (```ts) but no more backticks;
// a closing fence is only ``` (possibly surrounded by whitespace).
const FENCE_OPEN = /^[ \t]*```[^`]*$/;
const FENCE_CLOSE = /^[ \t]*```[ \t]*$/;
// The s flag: "." also matches U+2028/U+2029, so "(.*)$" always succeeds and
// the regexes can't backtrack quadratically on a line with such characters.
const HEADING = /^(#{1,3})[ \t]+(.*)$/s;
const BULLET = /^[ \t]*[-*][ \t]+(.*)$/s;
const ORDERED = /^[ \t]*(\d{1,9})[.)][ \t]+(.*)$/s;
/** A list item that starts with a work item reference, possibly in bold: "#54", "**#55** — note". */
const REF_ITEM = /^(\*\*|__)?#(\d{1,9})\1(?![\p{L}\p{N}_])(.*)$/su;
/** Blockquote ("> …"), e.g. a short verbatim quote from the project's documentation. */
const QUOTE = /^[ \t]*>[ \t]?(.*)$/s;

type ListKind = "ul" | "ol";

/** Reads a code block whose opening fence is on lines[i]. An unclosed
 * fence runs to the end (streaming). Returns the block and the next line. */
function readFence(lines: string[], i: number, ctx: Ctx): [ReactNode, number] {
  const info = lines[i].trim().slice(3);
  const code: string[] = [];
  i++;
  while (i < lines.length && !FENCE_CLOSE.test(lines[i])) code.push(lines[i++]);
  const open = i >= lines.length && !ctx.complete;
  const node = <CodeBlock key={nextKey(ctx)} code={code.join("\n")} lang={codeLang(info)} open={open} />;
  return [node, i + 1]; // skip the closing ``` (or past the end if it's missing)
}

/** Renders several lines with <br> between, each line parsed inline on its own. */
function renderLines(lines: string[], ctx: Ctx): ReactNode[] {
  const out: ReactNode[] = [];
  lines.forEach((line, idx) => {
    if (idx > 0) out.push(<br key={nextKey(ctx)} />);
    out.push(...renderInline(line, ctx, { bold: true, italic: true, links: MAX_LINK_DEPTH }));
  });
  return out;
}

function renderBlocks(text: string, ctx: Ctx): ReactNode[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  // While streaming, trailing blank lines don't end the last block (the next line may continue its list).
  while (!ctx.complete && lines.length > 1 && lines[lines.length - 1].trim() === "") lines.pop();
  const blocks: ReactNode[] = [];

  let para: string[] = [];
  // The paragraph is a blockquote ("> …").
  let quoted = false;
  let list: { kind: ListKind; start: number; items: string[][] } | null = null;

  const flushPara = () => {
    if (para.length) {
      const key = nextKey(ctx);
      blocks.push(
        quoted ? (
          <blockquote key={key}>{renderLines(para, ctx)}</blockquote>
        ) : (
          // "Tip: …" / "Tips: …" is shown as a gray box.
          <p key={key} className={/^tips?:/i.test(para[0]) ? "md-tip" : undefined}>
            {renderLines(para, ctx)}
          </p>
        ),
      );
    }
    para = [];
    quoted = false;
  };
  const flushList = (end = false) => {
    if (!list) return;
    // A list of only references: the caller's list card (see renderRefList).
    const refs =
      ctx.renderRefList && list.items.length >= 2 && (ctx.complete || !end)
        ? list.items.map((item) => (item.length === 1 ? REF_ITEM.exec(item[0]) : null))
        : [];
    const cardKey = refs.length && refs.every(Boolean) ? nextKey(ctx) : "";
    const listKey = nextKey(ctx);
    const items = list.items.map((item) => {
      const key = nextKey(ctx);
      return <li key={key}>{renderLines(item, ctx)}</li>;
    });
    const node =
      list.kind === "ul" ? (
        <ul key={listKey}>{items}</ul>
      ) : (
        <ol key={listKey} start={list.start === 1 ? undefined : list.start}>
          {items}
        </ol>
      );
    blocks.push(cardKey ? ctx.renderRefList!(refs.map((m) => ({ id: Number(m![2]), rest: m![3].trim() })), node, cardKey) : node);
    list = null;
  };
  const flushAll = (end?: boolean) => {
    flushPara();
    flushList(end);
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (FENCE_OPEN.test(line)) {
      flushAll();
      const [block, next] = readFence(lines, i, ctx);
      blocks.push(block);
      i = next;
      continue;
    }

    i++;

    if (line.trim() === "") {
      flushAll();
      continue;
    }

    const card = ctx.renderCard ? CARD_LINE.exec(line) : null;
    if (card) {
      flushAll();
      const node = ctx.renderCard!(card[1], nextKey(ctx));
      if (node != null) blocks.push(node);
      continue;
    }

    const item = ctx.renderItem ? ITEM_LINE.exec(line) : null;
    if (item) {
      flushAll();
      blocks.push(itemNode(ctx, Number(item[1]), true));
      continue;
    }

    const quote = QUOTE.exec(line);
    if (quote) {
      if (!quoted) flushAll();
      quoted = true;
      para.push(quote[1]);
      continue;
    }
    if (quoted) flushPara();

    const heading = HEADING.exec(line);
    if (heading) {
      flushAll();
      const key = nextKey(ctx);
      blocks.push(
        <p key={key} className="md-heading">
          <strong>{renderInline(heading[2], ctx, { bold: false, italic: true, links: MAX_LINK_DEPTH })}</strong>
        </p>,
      );
      continue;
    }

    const bullet = BULLET.exec(line);
    const ordered = bullet ? null : ORDERED.exec(line);
    if (bullet || ordered) {
      const kind: ListKind = bullet ? "ul" : "ol";
      flushPara();
      if (list && list.kind !== kind) flushList();
      if (!list) list = { kind, start: ordered ? Number(ordered[1]) : 1, items: [] };
      list.items.push([bullet ? bullet[1] : (ordered as RegExpExecArray)[2]]);
      continue;
    }

    // An indented line directly after a list item continues that item.
    if (list && /^[ \t]/.test(line)) {
      list.items[list.items.length - 1].push(line.trim());
      continue;
    }

    flushList();
    para.push(line);
  }
  flushAll(true);
  return blocks;
}

/** The assistant's answer: markdown → element. */
export function Markdown({ text, renderRef, paths, renderPath, renderSource, renderItem, renderCard, renderRefList, complete }: MarkdownProps): ReactNode {
  return <>{renderBlocks(text, { renderRef, paths, renderPath, renderSource, renderItem, renderCard, renderRefList, complete, n: 0 })}</>;
}

/** The user's text: only code spans, #id and paths — bold, italic and links are text. */
const USER_INLINE: InlineOpts = { bold: false, italic: false, links: 0 };

/** The user's messages: no markdown except code blocks (```) and inline code;
 * "#<id>" via renderRef and known paths via renderPath. Lists, bold and
 * links show verbatim, and line breaks are kept by the bubble's
 * `white-space: pre-wrap`. The message is always finished, so even an unclosed
 * code block gets a copy button. */
export function RefText({ text, renderRef, paths, renderPath }: MarkdownProps): ReactNode {
  const ctx: Ctx = { renderRef, paths, renderPath, complete: true, n: 0 };
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let seg: string[] = [];
  const flush = () => {
    if (seg.length) out.push(...renderInline(seg.join("\n"), ctx, USER_INLINE));
    seg = [];
  };
  let i = 0;
  while (i < lines.length) {
    if (FENCE_OPEN.test(lines[i])) {
      flush();
      const [block, next] = readFence(lines, i, ctx);
      out.push(block);
      i = next;
    } else {
      seg.push(lines[i++]);
    }
  }
  flush();
  return <>{out}</>;
}
