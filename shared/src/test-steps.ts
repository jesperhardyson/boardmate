// A Test Case's steps (`Microsoft.VSTS.TCM.Steps`): an XML document whose texts are
// HTML, entity-escaped inside the XML. DOM-free, so it runs in the engine, in the extension
// and in the tests (Node). Reading is strict: a structure it doesn't know gives null, and the
// caller then writes nothing, so a value we don't understand is never overwritten.
// Writing keeps every unchanged item byte-for-byte (shared steps always), so shared
// steps, @parameters and formatting the user made survive.
import { skipAttributes } from "./image-tokens";
import { decodeEntities, sanitizedTree, type SafeNode } from "./sanitize-html";

export type StepItem =
  | {
      kind: "step";
      id: number;
      action: string;
      expected: string;
      raw?: string;
      /** The step's HTML has more than plain lines (an image, a link, formatting): never reworded, the text would lose it. */
      rich?: boolean;
    }
  | { kind: "shared"; id: number; ref: number; raw: string };
export type ParsedSteps = { last: number; items: StepItem[] };

/** The Test Case field that holds the steps. */
export const STEPS_FIELD = "Microsoft.VSTS.TCM.Steps";

type Tag = { name: string; closing: boolean; self: boolean; attrs: Map<string, string>; end: number };

const EMPTY = (): ParsedSteps => ({ last: 0, items: [] });

/** Reads the Steps value. Empty → no steps; anything it doesn't recognize → null. */
export function parseSteps(xml: string | undefined | null): ParsedSteps | null {
  const s = (xml ?? "").trim();
  if (!s) return EMPTY();
  const root = readTag(s, 0);
  if (!root || root.closing || root.name !== "steps") return null;
  let last = intAttr(root, "last") ?? 0;
  if (root.self) return root.end === s.length ? { last, items: [] } : null;

  const items: StepItem[] = [];
  const ids = new Set<number>();
  let i = root.end;
  for (;;) {
    i = skipSpace(s, i);
    const tag = readTag(s, i);
    if (!tag) return null;
    if (tag.closing) {
      if (tag.name !== "steps" || skipSpace(s, tag.end) !== s.length) return null;
      break;
    }
    const item = tag.name === "step" ? readStep(s, i, tag) : tag.name === "compref" ? readCompref(s, i, tag) : null;
    if (!item || ids.has(item.item.id)) return null;
    ids.add(item.item.id);
    items.push(item.item);
    last = Math.max(last, item.item.id);
    i = item.end;
  }
  return { last, items };
}

/**
 * Builds the Steps value for `next`. Items that are unchanged against `base` (same id and
 * texts, and every shared step) are written from the base's raw source; changed steps keep
 * their id; new steps (an id that isn't in the base) get `last+1…`.
 */
export function serializeSteps(base: ParsedSteps, next: StepItem[]): string {
  const byId = new Map(base.items.map((item) => [item.id, item]));
  const used = new Set<number>();
  let last = base.last;
  let body = "";
  for (const item of next) {
    const old = byId.get(item.id);
    if (item.kind === "shared") {
      if (!old || old.kind !== "shared") throw new Error("shared steps must come from the base");
      body += old.raw;
      continue;
    }
    const action = clean(item.action);
    const expected = clean(item.expected);
    if (old && old.kind === "step") {
      if (used.has(item.id)) throw new Error("a step appears twice");
      used.add(item.id);
      if (old.raw && old.action === action && old.expected === expected) {
        body += old.raw;
        continue;
      }
      body += stepXml(item.id, action, expected);
    } else {
      body += stepXml(++last, action, expected);
    }
  }
  return `<steps id="0" last="${last}">${body}</steps>`;
}

/** The `@parameter` names in a text, each once ("@store"). An e-mail address is not a parameter. */
export function stepParams(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/(?<![\w.@])@([A-Za-z_][A-Za-z0-9_]*)/g)) found.add("@" + m[1]);
  return [...found];
}

function stepXml(id: number, action: string, expected: string): string {
  const type = expected ? "ValidateStep" : "ActionStep";
  return `<step id="${id}" type="${type}">${paramString(action)}${paramString(expected)}<description/></step>`;
}

function paramString(text: string): string {
  const html = `<DIV>${text.split("\n").map((line) => `<P>${escape(line)}</P>`).join("")}</DIV>`;
  return `<parameterizedString isformatted="true">${escape(html)}</parameterizedString>`;
}

function escape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Trims and normalizes line breaks (no empty lines), the same way parsed texts are. */
export function clean(text: string): string {
  return text
    .replace(NON_XML, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

function readStep(s: string, start: number, open: Tag): { item: StepItem; end: number } | null {
  const id = intAttr(open, "id");
  if (id === undefined) return null;
  const texts: string[] = [];
  let rich = false;
  let i = open.end;
  if (!open.self) {
    for (;;) {
      i = skipSpace(s, i);
      const tag = readTag(s, i);
      if (!tag) return null;
      if (tag.closing) {
        if (tag.name !== "step") return null;
        i = tag.end;
        break;
      }
      if (tag.name !== "parameterizedString" && tag.name !== "description") return null;
      let inner = "";
      i = tag.end;
      if (!tag.self) {
        const close = `</${tag.name}>`;
        const at = s.indexOf(close, i);
        if (at < 0) return null;
        inner = s.slice(i, at);
        // The texts are escaped; a "<" inside means a structure we don't know.
        if (inner.includes("<")) return null;
        i = at + close.length;
      }
      if (tag.name === "parameterizedString") {
        if (texts.length === 2) return null;
        const decoded = decodeEntities(inner);
        if (tag.attrs.get("isformatted") === "true" && RICH.test(decoded)) rich = true;
        texts.push(tag.attrs.get("isformatted") === "true" ? htmlText(decoded) : clean(decoded));
      }
    }
  }
  const raw = s.slice(start, i);
  return { item: { kind: "step", id, action: texts[0] ?? "", expected: texts[1] ?? "", raw, ...(rich ? { rich: true } : {}) }, end: i };
}

/** A shared steps reference, kept verbatim (it may contain nested elements). */
function readCompref(s: string, start: number, open: Tag): { item: StepItem; end: number } | null {
  const id = intAttr(open, "id");
  const ref = intAttr(open, "ref");
  if (id === undefined || ref === undefined) return null;
  let i = open.end;
  let depth = open.self ? 0 : 1;
  while (depth > 0) {
    const lt = s.indexOf("<", i);
    if (lt < 0) return null;
    const tag = readTag(s, lt);
    if (!tag) return null;
    if (tag.name === "compref" && !tag.self) depth += tag.closing ? -1 : 1;
    if (tag.name === "steps" && tag.closing) return null;
    i = tag.end;
  }
  return { item: { kind: "shared", id, ref, raw: s.slice(start, i) }, end: i };
}

function readTag(s: string, i: number): Tag | null {
  if (s[i] !== "<") return null;
  const gt = skipAttributes(s, i + 1);
  if (gt < 0) return null;
  let body = s.slice(i + 1, gt);
  const closing = body.startsWith("/");
  if (closing) body = body.slice(1);
  const self = !closing && body.endsWith("/");
  if (self) body = body.slice(0, -1);
  const m = /^[A-Za-z][\w.:-]*/.exec(body);
  if (!m) return null;
  const attrs = new Map<string, string>();
  for (const a of body.slice(m[0].length).matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs.set(a[1], decodeEntities(a[2] ?? a[3]));
  }
  return { name: m[0], closing, self, attrs, end: gt + 1 };
}

function intAttr(tag: Tag, name: string): number | undefined {
  const v = tag.attrs.get(name);
  return v !== undefined && /^\d{1,9}$/.test(v) ? Number(v) : undefined;
}

function skipSpace(s: string, i: number): number {
  while (i < s.length && (s[i] === " " || s[i] === "\n" || s[i] === "\r" || s[i] === "\t")) i++;
  return i;
}

const BLOCKS = new Set(["p", "li", "ul", "ol", "h3", "h4", "pre"]);
/** Any tag besides plain lines (div, p, br): an image, a link, a table, formatting. */
const RICH = /<(?!\/?(?:div|p|br)\b)\/?[a-z]/i;
/** Characters XML can't carry (C0 controls except tab/newline/CR, lone surrogates). */
const NON_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** A step's HTML as plain text: paragraphs, list items and <br> are lines; tags are dropped. */
function htmlText(html: string): string {
  // ADO's editor also writes lines as <div>…</div>, which the allowlist doesn't keep as a block.
  const tree = sanitizedTree(html.replace(/<\/?div\b[^>]*>/gi, "<br>"));
  const walk = (nodes: SafeNode[]): string =>
    nodes
      .map((n) => ("text" in n ? n.text : n.tag === "br" ? "\n" : BLOCKS.has(n.tag) ? `\n${walk(n.children)}\n` : walk(n.children)))
      .join("");
  return clean(walk(tree).replace(/ /g, " "));
}
