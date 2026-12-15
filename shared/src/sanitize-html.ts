// Allowlist for the model's HTML (format "formatted"). A small custom
// tokenizer without a DOM, so it runs anywhere: in the engine, in the extension
// and in the tests (Node). It reads the input once, forward, without regexes that can backtrack.
// Security does not rely on the tokenization being perfect: the output is built only from
// allowed tags without attributes and from escaped text.
import { skipAttributes } from "./image-tokens";

export const ALLOWED_TAGS = ["p", "ul", "ol", "li", "strong", "em", "b", "i", "h3", "h4", "code", "pre", "br"] as const;
export type AllowedTag = (typeof ALLOWED_TAGS)[number];
export type SafeNode = { tag: AllowedTag; children: SafeNode[] } | { text: string };

/** Tags whose content is removed completely (not just the tag). */
const DROP_CONTENT = new Set(["script", "style", "iframe", "noscript", "template", "textarea", "title", "xmp"]);
/** Nesting deeper than this is flattened (the text is kept), so recursive
 * rendering cannot blow the stack. */
const MAX_DEPTH = 32;
const NAMED = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", "\u00a0"],
  ["ndash", "\u2013"],
  ["mdash", "\u2014"],
]);
/** The window after `&` where ";" is searched for. Enough for all decoded entities (`&#x10FFFF;`). */
const MAX_ENTITY = 10;

const isLetter = (c: string) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z");
const isNameChar = (c: string) => isLetter(c) || (c >= "0" && c <= "9") || c === "-";

/** Parses HTML into a tree of allowed tags and text nodes. */
export function sanitizedTree(html: string): SafeNode[] {
  const root: SafeNode[] = [];
  const stack: { tag: AllowedTag; children: SafeNode[] }[] = [];
  const top = () => (stack.length ? stack[stack.length - 1].children : root);
  const addText = (t: string) => {
    if (!t) return;
    const kids = top();
    const last = kids[kids.length - 1];
    if (last && "text" in last) last.text += t;
    else kids.push({ text: t });
  };

  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    const textEnd = lt < 0 ? n : lt;
    if (textEnd > i) addText(decodeEntities(html.slice(i, textEnd)));
    if (lt < 0) break;
    i = lt;
    const next = html[i + 1] ?? "";

    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    const closing = next === "/";
    const nameStart = closing ? i + 2 : i + 1;
    if (!isLetter(html[nameStart] ?? "")) {
      if (closing || next === "!" || next === "?") {
        // Malformed tag (</ x>, <!doctype>, <?xml ?>): removed up to the next ">".
        const end = html.indexOf(">", i);
        i = end < 0 ? n : end + 1;
      } else {
        addText("<");
        i++;
      }
      continue;
    }

    let j = nameStart;
    while (j < n && isNameChar(html[j])) j++;
    const name = html.slice(nameStart, j).toLowerCase();
    const end = skipAttributes(html, j);
    if (end < 0) break; // an incomplete tag at the end is removed
    i = end + 1;

    if (closing) {
      const at = stack.map((e) => e.tag as string).lastIndexOf(name);
      if (at >= 0) stack.length = at;
      continue;
    }
    if (DROP_CONTENT.has(name)) {
      i = findClosingTag(html, i, name);
      continue;
    }
    if (!(ALLOWED_TAGS as readonly string[]).includes(name)) continue;
    const tag = name as AllowedTag;
    if (tag === "br") {
      top().push({ tag, children: [] });
    } else if (stack.length < MAX_DEPTH) {
      const el = { tag, children: [] as SafeNode[] };
      top().push(el);
      stack.push(el);
    }
  }
  return root;
}

/** Sanitizes HTML to the allowlist: allowed tags without attributes, escaped text. */
export function sanitizeHtml(html: string): string {
  return serialize(sanitizedTree(html));
}

function serialize(nodes: SafeNode[]): string {
  let out = "";
  for (const node of nodes) {
    if ("text" in node) out += escapeText(node.text);
    else if (node.tag === "br") out += "<br>";
    else out += `<${node.tag}>${serialize(node.children)}</${node.tag}>`;
  }
  return out;
}

function escapeText(s: string): string {
  return s.replace(/[&<>"]/g, (c) => `&${c === "&" ? "amp" : c === "<" ? "lt" : c === ">" ? "gt" : "quot"};`);
}

/** Position after </name …> (case-insensitive), or the end if it is missing. */
function findClosingTag(html: string, from: number, name: string): number {
  for (let k = html.indexOf("</", from); k >= 0; k = html.indexOf("</", k + 2)) {
    const after = k + 2 + name.length;
    if (html.slice(k + 2, after).toLowerCase() === name && !isNameChar(html[after] ?? "")) {
      const end = html.indexOf(">", after);
      return end < 0 ? html.length : end + 1;
    }
  }
  return html.length;
}

/** Decodes & < > " ' nbsp ndash mdash and numeric entities; everything else is left as text. */
export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  let out = "";
  let i = 0;
  for (let amp = s.indexOf("&"); amp >= 0; amp = s.indexOf("&", i)) {
    out += s.slice(i, amp);
    // Search for ";" only in a short window, so many "&" do not become quadratic.
    const semi = s.slice(amp + 1, amp + 1 + MAX_ENTITY).indexOf(";") + amp + 1;
    const body = semi > amp ? s.slice(amp + 1, semi) : "";
    const decoded = NAMED.get(body) ?? decodeNumeric(body);
    if (decoded !== undefined) {
      out += decoded;
      i = semi + 1;
    } else {
      out += "&";
      i = amp + 1;
    }
  }
  return out + s.slice(i);
}

function decodeNumeric(body: string): string | undefined {
  const m = /^#(?:x([0-9a-fA-F]{1,6})|([0-9]{1,7}))$/.exec(body);
  if (!m) return undefined;
  const cp = m[1] !== undefined ? parseInt(m[1], 16) : parseInt(m[2], 10);
  if (cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return undefined;
  return String.fromCodePoint(cp);
}
