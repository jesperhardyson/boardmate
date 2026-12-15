/*
 * Small, custom syntax highlighter for code blocks in the chat (no libraries:
 * highlight.js/Prism weigh 10–30 KB gzip).
 *
 * The output is only { text, kind } — the renderer turns each token into a
 * <span class="tok-…"> with the text as its child. No HTML is built or parsed,
 * so the coloring can never inject markup.
 *
 * The scanner is linear: one pass, and each step moves the index forward.
 * Closers for comments are searched with indexOf from the current position and we
 * jump straight there (or to the end if missing). No regexes that can
 * backtrack — only single characters are tested against WORD.
 */

export type TokenKind = "keyword" | "string" | "comment" | "number" | "plain";

export interface Token {
  text: string;
  kind: TokenKind;
}

/** Code longer than this isn't colored (a single plain token). */
export const MAX_HIGHLIGHT_CHARS = 20_000;

interface Lang {
  /** Keywords (lowercase when ci is set). */
  kw: Set<string>;
  /** Line comments. "#" only counts at the start or after whitespace (bash $#, yaml a#b). */
  line: string[];
  /** Block comments as [opener, closer]. */
  block: [string, string][];
  /** String delimiters. "`" may span several lines, the others end at line end. */
  quotes: string;
  /** Escape characters in strings. */
  esc: string;
  /** Keywords regardless of case. */
  ci: boolean;
}

function lang(kw: string, line: string, block: string, quotes: string, esc = "\\", ci = false): Lang {
  const b = block.split(" ");
  return {
    kw: new Set(kw.split(" ")),
    line: line ? line.split(" ") : [],
    block: block ? [[b[0]!, b[1]!]] : [],
    quotes,
    esc,
    ci,
  };
}

const LITERALS = "true false null";
// Shortened lists (bundle budget): the most common words per language.
const JS = lang("const let var function return if else for new class import export async await this " + LITERALS, "//", "/* */", "'\"`");
const CS = lang("using class public private static void var new return if else foreach string int " + LITERALS, "//", "/* */", "'\"");
const PY = lang("def class return if else for in import from None True False", "#", "", "'\"");
const SH = lang("if then else fi for do done echo", "#", "", "'\"");
const SQL = lang("select from where and or not insert into update set delete join on as order by null", "--", "/* */", "'\"", "\\", true);
const PS = lang("function param if else foreach return $true $false $null", "#", "<# #>", "'\"", "`", true);
const DATA = lang(LITERALS, "", "", '"');
const YAML = lang(LITERALS, "#", "", "'\"");

const LANGS: Record<string, Lang> = {};
for (const [names, def] of [
  ["ts tsx typescript js jsx javascript", JS],
  ["json", DATA],
  ["yaml yml", YAML],
  ["cs csharp c#", CS],
  ["py python", PY],
  ["sh bash shell zsh", SH],
  ["sql", SQL],
  ["ps1 powershell pwsh", PS],
] as const) {
  for (const name of names.split(" ")) LANGS[name] = def;
}

const WORD = /[\p{L}\p{N}_$]/u;

/** Colors `code` according to the language `langName`. Never throws; an unknown language or
 * too long code gives a single plain token. The token texts always join up to
 * exactly `code`. */
export function highlight(code: string, langName: string): Token[] {
  if (!code) return [];
  const def = LANGS[langName.toLowerCase()];
  if (def && code.length <= MAX_HIGHLIGHT_CHARS) {
    try {
      return scan(code, def);
    } catch {
      // Falls through to uncolored code.
    }
  }
  return [{ text: code, kind: "plain" }];
}

function scan(code: string, L: Lang): Token[] {
  const out: Token[] = [];
  const n = code.length;
  let i = 0;
  // Start of the current plain stretch.
  let plain = 0;
  const emit = (kind: TokenKind, end: number) => {
    if (i > plain) out.push({ text: code.slice(plain, i), kind: "plain" });
    out.push({ text: code.slice(i, end), kind });
    i = plain = end;
  };

  while (i < n) {
    const ch = code[i]!;
    let end = -1;

    for (const [open, close] of L.block) {
      if (code.startsWith(open, i)) {
        const j = code.indexOf(close, i + open.length);
        end = j < 0 ? n : j + close.length;
      }
    }
    if (end < 0) {
      for (const m of L.line) {
        if (code.startsWith(m, i) && (m !== "#" || i === 0 || /\s/.test(code[i - 1]!))) {
          const j = code.indexOf("\n", i);
          end = j < 0 ? n : j;
          break;
        }
      }
    }
    if (end >= 0) {
      emit("comment", end);
      continue;
    }

    if (L.quotes.includes(ch)) {
      let j = i + 1;
      while (j < n && code[j] !== ch && (ch === "`" || code[j] !== "\n")) j += code[j] === L.esc ? 2 : 1;
      emit("string", j < n && code[j] === ch ? j + 1 : Math.min(j, n));
      continue;
    }

    if (WORD.test(ch)) {
      const digit = ch >= "0" && ch <= "9";
      let j = i + 1;
      while (j < n && (WORD.test(code[j]!) || (digit && code[j] === "."))) j++;
      const word = code.slice(i, j);
      if (digit) emit("number", j);
      else if (L.kw.has(L.ci ? word.toLowerCase() : word)) emit("keyword", j);
      else i = j;
      continue;
    }

    i++;
  }
  if (i > plain) out.push({ text: code.slice(plain, i), kind: "plain" });
  return out;
}
