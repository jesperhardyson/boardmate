// Reply suggestions: the model ends the answer with
// lines "[suggestion] <text>". The filter removes them from the streamed text and collects them. Only a line that starts
// with a possible marker (whitespace, bullet or numbering, bold and then "[") is held until it is
// decided; all other text is streamed directly, so the user never sees the marker and the answer is not delayed.

/** The whole marker: optional quote (`>`), optional bullet (`-`, `*`, `+`, `•`, `1.`, `1)`), optional bold, then
 * the tag ([suggestion], or the short/plural [suggest]/[suggestions] some models write), regardless of case. */
const MARKER = /^[ \t]*(?:>[ \t]*)?(?:(?:[-*+•]|\d{1,3}[.)])[ \t]*)?(?:\*\*|__)?[ \t]*\[suggest(?:ions?)?\]/iu;
/** The start of a possible marker (every prefix of a marker matches). Anything else is decided directly as text. */
const MAYBE_MARKER = /^[ \t]*(?:>[ \t]*)?(?:(?:[-*+•]|\d{1,3}[.)]?)[ \t]*)?(?:\*{1,2}|_{1,2})?[ \t]*(?:\[[^\]\n]{0,12})?$/u;
/** A suggestion line's text is kept at most this long (the rest is dropped; validation cuts to 100 anyway). */
const MAX_LINE_CHARS = 1000;
/** At most this many suggestion lines are collected per round. */
const MAX_LINES = 20;

export interface SuggestionFilter {
  /** The next piece of the model's text; gives what should be streamed now (may be empty). */
  push(text: string): string;
  /** The round's end: gives held text that turned out not to be a marker. */
  end(): string;
  /** The suggestion lines' text (without marker and bold), in order. Validated by cleanReplySuggestions. */
  readonly suggestions: string[];
}

export function createSuggestionFilter(): SuggestionFilter {
  const suggestions: string[] = [];
  let mode: "text" | "maybe" | "suggestion" = "text";
  let lineStart = true;
  let buf = "";

  const record = () => {
    // Bold removed, as well as a leading colon or dash and quotes or <…> around the text.
    const text = buf
      .replace(/\*\*|__/g, "")
      .trim()
      .replace(/^[:\-–—•][ \t]*/u, "")
      .replace(/^["“<](.*)["”>]$/u, "$1")
      .trim();
    if (suggestions.length < MAX_LINES) suggestions.push(text);
    buf = "";
  };

  function push(text: string): string {
    let out = "";
    for (const ch of text) {
      if (mode === "suggestion") {
        if (ch === "\n") {
          record();
          mode = "text";
          lineStart = true;
        } else if (buf.length < MAX_LINE_CHARS) {
          buf += ch;
        }
        continue;
      }
      if (mode === "text") {
        if (!lineStart || ch === "\n") {
          out += ch;
          lineStart = ch === "\n";
          continue;
        }
        mode = "maybe";
        buf = "";
      }
      // A possible marker at the start of the line.
      buf += ch;
      if (MARKER.test(buf)) {
        mode = "suggestion";
        buf = "";
      } else if (!MAYBE_MARKER.test(buf)) {
        out += buf;
        buf = "";
        mode = "text";
        lineStart = ch === "\n";
      }
    }
    return out;
  }

  function end(): string {
    let out = "";
    if (mode === "suggestion") record();
    else if (mode === "maybe") out = buf;
    buf = "";
    mode = "text";
    lineStart = true;
    return out;
  }

  return { push, end, suggestions };
}
