// Reply suggestions: the model ends the answer with at most three
// lines "[suggestion] <text>", the engine extracts them and sends the `reply-suggestions` chunk. The same cleaning
// is used in the engine (before the chunk) and in the client (the chunk and sessionStorage), so the suggestions are always plain,
// short text. Imported by path, not via the shared index (the hub's initial script does not need it).

/** At most this many suggestions are shown. */
export const MAX_REPLY_SUGGESTIONS = 3;
const MIN_CHARS = 2;
const MAX_CHARS = 100;
/** At most this many entries are examined (a huge list from a broken source costs nothing). */
const MAX_SCANNED = 20;

/** A suggestion as plain text on one line, or null if it is not usable. */
function cleanOne(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw
    .slice(0, 1000)
    // Invisible format characters (direction changes, zero width) removed completely.
    .replace(/\p{Cf}/gu, "")
    // Control characters and line breaks become spaces.
    .replace(/\p{Cc}/gu, " ")
    // Markdown links and images become their text; bold disappears.
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length >= MIN_CHARS && text.length <= MAX_CHARS ? text : null;
}

/** Valid suggestions: at most three, 2–100 characters, plain text, without duplicates (case-insensitive). Invalid ones are silently dropped. */
export function cleanReplySuggestions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, MAX_SCANNED)) {
    const text = cleanOne(item);
    if (text === null || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
    if (out.length === MAX_REPLY_SUGGESTIONS) break;
  }
  return out;
}
