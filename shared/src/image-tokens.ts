// Images in HTML fields when the model rewrites the field.
// The model only sees markers ([image 1], [image 2] … in document order; the token is kept as is), never an address.
// When writing, the markers become safe copies of the images in the field's CURRENT value, never anything from the model's text.

/** `<img` followed by whitespace, `/`, `>` or the end (not `<image>` or `<imgx>`). */
const IMG_START = /<img(?=[\s/>]|$)/gi;
/** A marker; case-insensitive and tolerates a missing space. */
const TOKEN = /\[image ?(\d{1,3})\]/gi;
/** Attribute values that may be written back inside quotes. */
const SAFE_VALUE = /^[^"<>`\u0000-\u001f\u007f]*$/;
/** Only web addresses and raster images as data URIs (SVG can carry scripts). */
const SAFE_SRC = /^(?:https?:\/\/|data:image\/(?:png|jpeg|gif|webp);base64,)/i;

/** Shared with the allowlist (sanitize-html.ts). Index of the tag's ">" after the name, or -1. Quoted attribute values may contain ">". */
export function skipAttributes(html: string, from: number): number {
  for (let j = from; j < html.length; j++) {
    const c = html[j];
    if (c === ">") return j;
    if (c !== "=") continue;
    let k = j + 1;
    while (html[k] === " " || html[k] === "\t" || html[k] === "\n" || html[k] === "\r") k++;
    const q = html[k];
    if (q === '"' || q === "'") {
      const close = html.indexOf(q, k + 1);
      if (close < 0) return -1;
      j = close;
    }
  }
  return -1;
}

/** Replaces each `<img>` (linear; `>` in quoted attributes is tolerated) with `fn(tag, number)`. */
function mapImages(html: string, fn: (tag: string, n: number) => string): string {
  let out = "";
  let i = 0;
  let n = 0;
  IMG_START.lastIndex = 0;
  for (let m = IMG_START.exec(html); m; m = IMG_START.exec(html)) {
    const end = skipAttributes(html, m.index + 4);
    // An unclosed tag takes the rest (as in the allowlist).
    const close = end < 0 ? html.length : end + 1;
    out += html.slice(i, m.index) + fn(html.slice(m.index, close), ++n);
    i = IMG_START.lastIndex = close;
  }
  return out + html.slice(i);
}

/** The field's `<img>` tags in document order, raw. */
export function imageTags(html: string): string[] {
  const tags: string[] = [];
  mapImages(html, (tag) => (tags.push(tag), ""));
  return tags;
}

/** Each `<img>` becomes `[image N]` on its own line; the address is never included. */
export const tokenizeImages = (html: string): string => mapImages(html, (_, n) => `<br>[image ${n}]<br>`);

/** Removes all `<img>` (input where the images cannot be preserved). */
export const stripImages = (html: string): string => mapImages(html, () => "");

/** A safe copy of the tag (src, alt, width, height), or null if src is missing or not safe. */
function safeImage(tag: string): string | null {
  const attrs = new Map<string, string>();
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+)))?/g;
  const body = tag.slice(4);
  for (let m = re.exec(body); m; m = re.exec(body)) {
    const name = m[1].toLowerCase();
    // The first occurrence wins, as in HTML.
    if (!attrs.has(name)) attrs.set(name, m[2] ?? m[3] ?? m[4] ?? "");
  }
  const src = attrs.get("src");
  if (!src || !SAFE_VALUE.test(src) || !SAFE_SRC.test(src)) return null;
  let out = `<img src="${src}"`;
  const alt = attrs.get("alt");
  if (alt !== undefined && SAFE_VALUE.test(alt)) out += ` alt="${alt}"`;
  for (const k of ["width", "height"]) {
    const v = attrs.get(k);
    if (v && /^\d{1,5}$/.test(v)) out += ` ${k}="${v}"`;
  }
  return `${out}>`;
}

/**
 * Replaces the markers in `value` (the HTML being written) with the images in `current` (the field's current value).
 * Unknown markers and repeats are removed. `lost` = images in `current` that were not placed, `count` = all.
 */
export function placeImages(value: string, current: string): { html: string; lost: number; count: number } {
  const images = imageTags(current).map(safeImage);
  const used = new Set<number>();
  const html = value.replace(TOKEN, (_, d: string) => {
    const n = Number(d);
    const img = images[n - 1];
    if (!img || used.has(n)) return "";
    used.add(n);
    return img;
  });
  return { html, lost: images.length - used.size, count: images.length };
}

/** Text and image numbers in order (the preview's chips). */
export function splitImageTokens(text: string): (string | number)[] {
  return text
    .split(/\[image ?(\d{1,3})\]/i)
    .map((part, i) => (i % 2 ? Number(part) : part))
    .filter((part) => part !== "");
}
