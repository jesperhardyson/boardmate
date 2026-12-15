import { textToHtml } from "./html";

// The chat's field suggestions for html fields: the model writes simple markdown (paragraphs, bulleted and numbered lists,
// bold, italic, headings). It becomes HTML when the suggestion is written, instead of appearing as text in the field.
// The same parsing builds the card's preview (elements) and the value that is written (HTML string).
// Safe by construction: every piece of text goes through `txt` (textToHtml escapes it) and the only tags are
// our own, without attributes, from the allowlist (p ul ol li strong em h3 br); the inline elements contain only text,
// so nothing can be nested incorrectly. The output is therefore a fixed point for sanitizeHtml (tested), without the hub's lazy code
// having to carry the allowlist's parser (the hub's budget). Image markers ([image N]) stay as text for placeImages.

/** The markdown subset as elements: `el` gets the tag and the children, `txt` a piece of text. */
export function markdownTree<T>(text: string, el: (tag: string, kids: T[]) => T, txt: (s: string) => T): T[] {
  const inline = (s: string): T[] =>
    s
      .split(/(\*\*\S.*?\*\*|(?<![*\w])\*[^\s*][^*]*?\*(?![*\w]))/)
      .map((p, i) => (i % 2 ? (p[1] === "*" ? el("strong", [txt(p.slice(2, -2))]) : el("em", [txt(p.slice(1, -1))])) : txt(p)));
  const out: T[] = [];
  let para: T[] = [];
  let items: T[][] = [];
  let list = "";
  const flush = () => {
    if (para.length) out.push(el("p", para));
    para = [];
  };
  const close = (next = "") => {
    if (list !== next && items.length) {
      out.push(el(list, items.map((kids) => el("li", kids))));
      items = [];
    }
    list = next;
  };
  for (const line of text.split("\n")) {
    // [whole line, bullet (- * •), number, heading (#), text]
    const m = /^\s*(?:([-*•])|(\d+)[.)]|(#+))\s+(.*)/.exec(line);
    if (!line.trim()) flush(); // an empty line ends a paragraph; a list continues if the next line is a bullet
    else if (items.length && /^\s/.test(line) && !para.length) {
      // Indented line under a bullet (continuation, "Expected: …" or sub-bullet): belongs to the bullet, so a
      // numbered list does not restart at 1 (ol gets no start attribute). The sub-bullet keeps its marker.
      items[items.length - 1]!.push(el("br", []), ...inline(line.trim()));
    } else if (m && !m[3]) {
      flush();
      close(m[1] ? "ul" : "ol");
      items.push(inline(m[4]!.trim()));
    } else {
      close();
      if (m) {
        flush();
        out.push(el("h3", inline(m[4]!.trim())));
      } else para.push(...(para.length ? [el("br", [])] : []), ...inline(line.trim()));
    }
  }
  flush();
  close();
  return out;
}

/** The markdown subset → HTML for an html field. Plain text without markdown becomes the same as `textToHtml`. */
export function markdownToHtml(text: string): string {
  const out = markdownTree<string>(text, (tag, kids) => (tag === "br" ? "<br>" : `<${tag}>${kids.join("")}</${tag}>`), textToHtml);
  const html = out.join("");
  // A single paragraph is written as before (no <p> around it), so plain text does not change.
  return out.length === 1 && html.startsWith("<p>") ? html.slice(3, -4) : html;
}
