import { sanitizedTree, type SafeNode } from "./sanitize-html";
import { dropExistingBlocks } from "./proposal-blocks";

// The model is asked to write simple markdown in html field suggestions, but sometimes sends HTML anyway (<ul><li>…). The engine
// converts such HTML to the same markdown subset before the suggestion goes to the client: first through the allowlist's parser
// (sanitizedTree: scripts, attributes, on* events and links disappear), then to markdown text. The card's
// preview and the writing then parse it like any other markdown (markdownTree, which escapes the text), so
// the hub needs neither the allowlist's parser nor its own HTML path (the hub's budget). Used only by the engine and
// imported by path. Also reads a field's current HTML as lines (the duplicate check on append).

/** Tags that decide the value is HTML. Dangerous tags count too, so they are stripped instead of shown. */
const HTML_TAG = /<\/?(?:p|ul|ol|li|br|strong|em|b|i|h[1-6]|div|span|code|pre|a|table|tr|td|script|style|img|iframe)(?:\s[^<>]*)?\/?>/i;
/** Block tags: with them HTML's whitespace rules apply (line breaks in the text are spaces). */
const BLOCK_TAG = /<(?:p|ul|ol|li|br|h[1-6]|div|pre|table|tr)[\s/>]/i;
/** Blocks the allowlist lacks but that should become line breaks (ADO's editor writes a <div> per line). */
const EXTRA_BLOCKS = /<\/?(?:div|tr|table|tbody|thead|blockquote|section|article|h1|h2|h5|h6)(?:\s[^<>]*)?>/gi;

/** Does the text contain HTML tags (the allowlist's or ones to be stripped)? */
export function looksLikeHtml(text: string): boolean {
  return HTML_TAG.test(text);
}

type Tag = Extract<SafeNode, { tag: string }>;
const INLINE = new Set(["strong", "b", "em", "i", "code", "br"]);
const isInline = (n: SafeNode): boolean => "text" in n || INLINE.has(n.tag);

/** HTML (e.g. the model's <ul><li>) → simple markdown: sanitized with the allowlist, no attributes, text as text. */
export function htmlToMarkdown(html: string): string {
  const blocky = BLOCK_TAG.test(html);
  const nodes = sanitizedTree(html.replace(EXTRA_BLOCKS, "<br>"));
  const space = (s: string) => (blocky ? s.replace(/\s+/g, " ") : s);

  /** Inline content as text; blocks inside it (e.g. <p> in a bullet) become their own lines. */
  const inline = (list: SafeNode[]): string =>
    list
      .map((n): string => {
        if ("text" in n) return space(n.text);
        const inner = inline(n.children);
        if (n.tag === "br") return "\n";
        if (n.tag === "strong" || n.tag === "b") return inner.trim() ? `**${inner.trim()}**` : inner;
        if (n.tag === "em" || n.tag === "i") return inner.trim() ? `*${inner.trim()}*` : inner;
        if (n.tag === "ul" || n.tag === "ol") return `\n${listMd(n)}\n`;
        return n.tag === "code" ? inner : `\n${inner}\n`;
      })
      .join("");
  const lines = (s: string): string[] => s.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  /** A list: one line per item, continuations (and nested lists) indented under the item. */
  const listMd = (el: Tag): string =>
    el.children
      .map((li) => lines("text" in li || li.tag !== "li" ? inline([li]) : inline(li.children)))
      .filter((ls) => ls.length > 0)
      .map((ls, i) => [`${el.tag === "ol" ? `${i + 1}.` : "-"} ${ls[0]}`, ...ls.slice(1).map((l) => `  ${l}`)].join("\n"))
      .join("\n");

  const blocks: string[] = [];
  let run: SafeNode[] = [];
  const flush = () => {
    const ls = lines(inline(run));
    if (ls.length) blocks.push(ls.join("\n"));
    run = [];
  };
  for (const n of nodes) {
    if (isInline(n)) {
      run.push(n);
      continue;
    }
    flush();
    const el = n as Tag;
    if (el.tag === "ul" || el.tag === "ol") {
      const l = listMd(el);
      if (l) blocks.push(l);
    } else if (el.tag === "li") {
      const ls = lines(inline(el.children));
      if (ls.length) blocks.push([`- ${ls[0]}`, ...ls.slice(1).map((l) => `  ${l}`)].join("\n"));
    } else if (el.tag === "h3" || el.tag === "h4") {
      const ls = lines(inline(el.children));
      if (ls.length) blocks.push(`### ${ls.join(" ")}`);
    } else {
      run = el.children;
      flush();
    }
  }
  flush();
  return blocks.join("\n\n");
}

/** The result of `prepareHtmlFieldText`. */
export interface PreparedFieldText {
  /** The value as simple markdown (what the card shows and the writing converts with markdownToHtml). */
  text: string;
  /** The value was HTML and was converted (sanitized with the allowlist). */
  wasHtml: boolean;
  /** Blocks in the addition that already existed in the field and were removed (only append with a known current value). */
  removed: number;
  /** Append: nothing new remained; the suggestion should be rejected. */
  nothingNew: boolean;
}

/**
 * A suggestion's text for an html field (description, acceptance criteria, repro steps, custom html fields) in one step: HTML from the model
 * becomes markdown (`looksLikeHtml` → `htmlToMarkdown`), and on `append` with the field's current HTML (`currentHtml`)
 * blocks that already exist are removed (`dropExistingBlocks`). Without `currentHtml` no duplicate check is done. Only for
 * html fields (title, tags, state … are plain text). A client without the allowlist's parser can do the same
 * duplicate check with `dropExistingBlocks` and the field's text (e.g. htmlToText).
 */
export function prepareHtmlFieldText(value: string, opts: { mode: "replace" | "append"; currentHtml?: string }): PreparedFieldText {
  const wasHtml = looksLikeHtml(value);
  const text = wasHtml ? htmlToMarkdown(value) : value;
  if (opts.mode !== "append" || opts.currentHtml === undefined) return { text, wasHtml, removed: 0, nothingNew: false };
  const r = dropExistingBlocks(text, htmlToMarkdown(opts.currentHtml));
  return { text: r.text, wasHtml, removed: r.removed, nothingNew: r.nothingNew };
}
