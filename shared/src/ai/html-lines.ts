import { stripImages } from "../index";
// HTML field → lines of plain text: the Insights input and template values read from the work item
// (same shape as the form's values, which are read as plain text).

/** Longer field values are capped before parsing (the prompt caps far below that anyway). */
const MAX_HTML_CHARS = 50_000;

/** Removes <script>/<style> blocks in one linear pass (a lazy-matching regex is quadratic on nasty HTML). */
export function stripBlocks(html: string): string {
  const lower = html.toLowerCase();
  let out = "";
  let i = 0;
  while (i < html.length) {
    const s = lower.indexOf("<script", i);
    const t = lower.indexOf("<style", i);
    const start = s < 0 ? t : t < 0 ? s : Math.min(s, t);
    if (start < 0) return out + html.slice(i);
    out += `${html.slice(i, start)} `;
    const end = lower.indexOf(lower.startsWith("<script", start) ? "</script" : "</style", start);
    if (end < 0) return out; // unclosed block: the rest is the block's content
    const close = lower.indexOf(">", end);
    i = close < 0 ? html.length : close + 1;
  }
  return out;
}

/** HTML → lines: blocks and <br> become line breaks, tags removed, entities decoded, empty lines removed. Linear time. */
export function htmlToLines(html: string): string {
  // Images removed before capping: a truncated <img> would otherwise leave the URL as text.
  return stripBlocks(stripImages(html).slice(0, MAX_HTML_CHARS))
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^<>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "")
    .join("\n");
}


const BLOCK_TAGS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "table", "blockquote", "pre", "hr"]);

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d{1,6});/g, (_, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&amp;/g, "&");
}

/**
 * HTML field → compact text for the chat's get_work_item (token quick wins): ADO's HTML (inline styles, divs, spans)
 * often costs twice the text. Blocks and <br> become lines, list items keep "- " or "1. ", links keep an http(s)
 * address that adds something as "text (address)", image markers ([image N], already tokenized) stay as text.
 * One linear pass over the tags.
 */
export function htmlToCompactText(html: string): string {
  const src = stripBlocks(html.slice(0, MAX_HTML_CHARS));
  let out = "";
  const lists: { ordered: boolean; n: number }[] = [];
  let link: { href: string; start: number } | null = null;
  for (const m of src.matchAll(/<[^<>]*>|[^<]+|</g)) {
    const tok = m[0];
    if (tok[0] !== "<" || tok === "<") {
      out += decodeEntities(tok);
      continue;
    }
    const tm = /^<\s*(\/?)\s*([a-z][a-z0-9]*)/i.exec(tok);
    if (!tm) continue;
    const closing = tm[1] === "/";
    const name = tm[2]!.toLowerCase();
    if (name === "br" || BLOCK_TAGS.has(name)) {
      out += "\n";
    } else if (name === "ul" || name === "ol") {
      if (closing) lists.pop();
      else lists.push({ ordered: name === "ol", n: 0 });
      out += "\n";
    } else if (name === "li") {
      out += "\n";
      if (!closing) {
        const list = lists[lists.length - 1];
        out += list?.ordered ? `${++list.n}. ` : "- ";
      }
    } else if (name === "td" || name === "th") {
      out += " ";
    } else if (name === "a") {
      if (!closing) {
        link = { href: decodeEntities(/\bhref\s*=\s*["']([^"']*)["']/i.exec(tok)?.[1] ?? "").trim(), start: out.length };
      } else if (link) {
        const text = out.slice(link.start).replace(/\s+/g, " ").trim();
        if (/^https?:\/\//i.test(link.href) && text !== link.href) out += text === "" ? link.href : ` (${link.href})`;
        link = null;
      }
    }
  }
  return out
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "")
    .join("\n");
}
