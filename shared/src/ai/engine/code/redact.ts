// Masking of secrets in code, diffs and PR text before the model or a card sees them.
// Catches common forms, not all: the settings say so.

const MASK = "«redacted»";
const KEY_BLOCK = `-----BEGIN PRIVATE KEY----- ${MASK} -----END PRIVATE KEY-----`;

/** As many line breaks as the block had, so line numbers after the block stay correct. */
function newlines(text: string, from: number, to: number): string {
  let n = 0;
  for (let i = text.indexOf("\n", from); i >= 0 && i < to; i = text.indexOf("\n", i + 1)) n++;
  return "\n".repeat(n);
}

/** Whole private key blocks; a block without an end is masked to the end of the text. The line count is kept.
 * Linear (indexOf forward). */
function maskKeyBlocks(text: string): string {
  let out = "";
  let i = 0;
  for (;;) {
    const begin = text.indexOf("-----BEGIN ", i);
    if (begin < 0) return out + text.slice(i);
    const headerEnd = text.indexOf("-----", begin + 11);
    if (headerEnd < 0) return out + text.slice(i);
    if (!text.slice(begin + 11, headerEnd).endsWith("PRIVATE KEY")) {
      out += text.slice(i, headerEnd);
      i = headerEnd;
      continue;
    }
    out += text.slice(i, begin) + KEY_BLOCK;
    const end = text.indexOf("-----END ", headerEnd + 5);
    const close = end < 0 ? -1 : text.indexOf("-----", end + 9);
    if (close < 0) return out + newlines(text, begin, text.length);
    out += newlines(text, begin, close);
    i = close + 5;
  }
}

// The keyword anywhere in the name (DB_PASSWORD, accessToken, ClientSecret), an optional quote and,
// for web.config, "value", then ":" or "=". No word boundary: _ and camelCase give no boundary before the word.
// The [:=] suffix right after keeps false matches down (tokenizer, path). No nested quantifiers.
const KEY_VALUE = /(?:password|passwd|pwd|secret|token|apikey|api_key|client_secret|connectionstring|accountkey|pat)["']?(?:[ \t]+value)?[ \t]*[:=][ \t]*/gi;

/** The value after "key=": inside quotes up to the next matching unescaped quote, otherwise up to end of line, ";" or a quote. */
function maskValues(text: string): string {
  let out = "";
  let i = 0;
  KEY_VALUE.lastIndex = 0;
  for (let m = KEY_VALUE.exec(text); m; m = KEY_VALUE.exec(text)) {
    let start = m.index + m[0].length;
    if (start < i) continue;
    let end: number;
    const q = text[start];
    if (q === '"' || q === "'") {
      start += 1;
      // Up to the closing quote, skipping backslash-escaped ones ("abc\"def"); without one, to the end of the line.
      end = start;
      while (end < text.length && text[end] !== q && text[end] !== "\n") end += text[end] === "\\" && text[end + 1] !== "\n" ? 2 : 1;
      end = Math.min(end, text.length);
    } else {
      end = start;
      while (end < text.length && !"\n\r;\"'".includes(text[end])) end++;
    }
    if (end > start) {
      out += text.slice(i, start) + MASK;
      i = end;
    }
    KEY_VALUE.lastIndex = Math.max(end, KEY_VALUE.lastIndex);
  }
  return out + text.slice(i);
}

/** Masks private keys and values after password/key keywords. Linear time. */
export function redactSecrets(text: string): string {
  return maskValues(maskKeyBlocks(text));
}
