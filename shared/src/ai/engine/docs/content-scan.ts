import { DOC_SNIPPET_CAP } from "./doc-types";

// Content search for the fallback (wiki and .md in repos) when ADO Search is missing
// or gives no hits. Candidates are picked by title and path, a limited number
// are read (caps on count, concurrency, time and size in the sources)
// and sorted by the search terms' hits in the content. No content is stored: the text
// is only used for the score and the snippet in this call.

/** At most this many pages/files are read per source and search. Small wikis fit entirely. */
export const SCAN_PAGE_CAP = 20;
/** This many reads run at the same time. */
export const SCAN_CONCURRENCY = 4;
/** Total time for the reads in one search; after that no new ones start and running ones are aborted. */
export const SCAN_BUDGET_MS = 5_000;
/** A response (JSON with the page content) is only parsed if it is at most this large. */
export const SCAN_MAX_BYTES = 256 * 1024;
/** This much text per page is scored. */
const SCAN_TEXT_CAP = 100_000;
const MAX_TERMS = 12;
const SNIPPET_LEAD = 60;

/** Common question words and small words (folded, without diacritics) that say nothing about the content. */
const STOPWORDS = new Set([
  "and", "that", "it", "its", "the", "a", "an", "of", "to", "in", "on", "at", "by", "for", "with", "as",
  "is", "are", "was", "were", "be", "been", "will", "shall", "should", "can", "could", "has", "have", "had",
  "what", "which", "how", "when", "where", "why", "who", "whose", "we", "us", "our", "i", "you", "your",
  "my", "about", "from", "not", "so", "then", "now", "or", "but", "there", "do", "does", "did", "use",
  "using", "this", "these", "those", "some", "any", "all",
]);

/** English inflection suffixes, longest first; removed only if at least four characters remain. */
const SUFFIXES = ["ing", "ed", "es", "s"];

/** Titles that usually describe the project as a whole (folded, without ".md"). */
const OVERVIEW_TITLES = new Set([
  "home", "start", "start page", "overview", "product information", "product", "about the project",
  "about", "readme", "introduction", "intro", "index", "project description", "project information",
  "project plan", "project",
]);

export interface Term {
  /** Folded and stemmed form. */
  stem: string;
  /** true: words in the text that start with the stem count (words with at least five characters). */
  prefix: boolean;
}

/** Lowercase without diacritics ("Über" → "uber"), character by character so
 * that the length, and so the positions, are the same as in the original text. */
export function fold(s: string): string {
  let out = "";
  for (const ch of s) {
    const lower = ch.toLowerCase();
    const bare = lower.normalize("NFD").replace(/\p{M}/gu, "");
    out += bare.length === ch.length ? bare : lower.length === ch.length ? lower : ch;
  }
  return out;
}

function tokens(folded: string): string[] {
  return folded.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
}

function stem(word: string): string {
  for (const suf of SUFFIXES) {
    if (word.endsWith(suf) && word.length - suf.length >= 4) return word.slice(0, -suf.length);
  }
  return word;
}

/** The search terms: folded, without stopwords (if any word remains), words with at least five
 * characters stemmed and prefix-matched, duplicates removed, at most MAX_TERMS. */
export function queryTerms(query: string): Term[] {
  const all = tokens(fold(query.normalize("NFC")));
  const kept = all.filter((w) => !STOPWORDS.has(w));
  const out: Term[] = [];
  for (const w of kept.length > 0 ? kept : all) {
    const t: Term = w.length >= 5 ? { stem: stem(w), prefix: true } : { stem: w, prefix: false };
    if (!out.some((o) => o.stem === t.stem)) out.push(t);
    if (out.length >= MAX_TERMS) break;
  }
  return out;
}

function pathParts(path: string): { full: string; title: string } {
  const full = fold(path.replace(/\.md$/i, "")).replace(/[-_]+/g, " ");
  return { full, title: full.split("/").filter(Boolean).pop() ?? "" };
}

/** The search term in the title (2), elsewhere in the path (1) or not at all (0). */
export function termInPath(path: string, term: Term): number {
  const { full, title } = pathParts(path);
  if (title.includes(term.stem)) return 2;
  return full.includes(term.stem) ? 1 : 0;
}

export function pathScore(path: string, terms: Term[]): number {
  return terms.reduce((sum, t) => sum + termInPath(path, t), 0);
}

export function isOverviewTitle(path: string): boolean {
  return OVERVIEW_TITLES.has(pathParts(path).title.trim());
}

export interface Candidate<T> {
  item: T;
  pathScore: number;
  overview: boolean;
}

/**
 * Which pages to read, in order: a hit in title/path first, then
 * overview pages (Home, Overview, Product information, README …), then
 * `bonus` (e.g. docs/ in repos), shallow pages before deep ones and last alphabetical order.
 */
export function orderCandidates<T extends { path: string }>(
  items: T[],
  terms: Term[],
  cap: number,
  bonus: (path: string) => number = () => 0,
): Candidate<T>[] {
  const scored = items.map((item) => ({
    item,
    pathScore: pathScore(item.path, terms),
    overview: isOverviewTitle(item.path),
    bonus: bonus(item.path),
    depth: item.path.split("/").filter(Boolean).length,
  }));
  scored.sort(
    (a, b) =>
      b.pathScore - a.pathScore ||
      Number(b.overview) - Number(a.overview) ||
      b.bonus - a.bonus ||
      a.depth - b.depth ||
      a.item.path.localeCompare(b.item.path),
  );
  return scored.slice(0, cap).map(({ item, pathScore: p, overview }) => ({ item, pathScore: p, overview }));
}

function countMatches(words: Map<string, number>, term: Term): number {
  if (!term.prefix) return words.get(term.stem) ?? 0;
  let n = 0;
  for (const [w, c] of words) if (w.startsWith(term.stem)) n += c;
  return n;
}

function firstMatch(folded: string, term: Term): number {
  const esc = term.stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc}${term.prefix ? "" : "(?![\\p{L}\\p{N}])"}`, "u");
  return folded.search(re);
}

/**
 * Score per read page: each search term found in the text gives idf × (1 + ln tf)
 * (tf at most 5, idf over the read pages) plus 1 for coverage; title/path
 * weighs 1.5 per point and an overview page gets +1 when something else matched.
 * Pages without a hit are left out. The snippet starts just before the first hit
 * of the rarest search term.
 */
export function rankByContent<T>(
  docs: { item: T; pathScore: number; overview: boolean; text: string }[],
  terms: Term[],
): { item: T; score: number; snippet: string }[] {
  const prepared = docs.map((d) => {
    const text = d.text.normalize("NFC").slice(0, SCAN_TEXT_CAP);
    const folded = fold(text);
    const words = new Map<string, number>();
    for (const w of tokens(folded)) words.set(w, (words.get(w) ?? 0) + 1);
    return { ...d, text, folded, counts: terms.map((t) => countMatches(words, t)) };
  });
  const n = Math.max(1, prepared.length);
  const idf = terms.map((_, i) => {
    const df = prepared.filter((p) => p.counts[i] > 0).length;
    return Math.log(1 + n / Math.max(1, df));
  });

  const out: { item: T; score: number; snippet: string }[] = [];
  for (const p of prepared) {
    let content = 0;
    let best = -1;
    p.counts.forEach((c, i) => {
      if (c <= 0) return;
      content += idf[i] * (1 + Math.log(Math.min(c, 5))) + 1;
      if (best < 0 || idf[i] > idf[best]) best = i;
    });
    let score = content + 1.5 * p.pathScore;
    if (score <= 0) continue;
    if (p.overview) score += 1;
    const at = best >= 0 ? firstMatch(p.folded, terms[best]) : -1;
    const start = at > 0 ? Math.max(0, at - SNIPPET_LEAD) : 0;
    out.push({ item: p.item, score, snippet: p.text.slice(start, start + DOC_SNIPPET_CAP) });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Reads `items` with at most `concurrency` at a time within `budgetMs`: after
 * the time limit no new reads start, and running ones get an aborted signal
 * (and count as null even if they do not listen to it). A throw becomes null.
 * The order is kept.
 */
export async function scanContents<T>(
  items: T[],
  read: (item: T, signal: AbortSignal) => Promise<string | null>,
  opts: { concurrency: number; budgetMs: number; now?: () => number },
): Promise<(string | null)[]> {
  const now = opts.now ?? Date.now;
  const deadline = now() + opts.budgetMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.budgetMs);
  const aborted = new Promise<null>((resolve) => controller.signal.addEventListener("abort", () => resolve(null)));
  const out: (string | null)[] = new Array<string | null>(items.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      if (now() >= deadline || controller.signal.aborted) continue;
      try {
        out[i] = await Promise.race([read(items[i], controller.signal), aborted]);
      } catch {
        out[i] = null;
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(opts.concurrency, items.length) }, worker));
  } finally {
    clearTimeout(timer);
  }
  return out;
}
