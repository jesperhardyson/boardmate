import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Names that must never appear in the repo (file names or text content, case-insensitive), for example the names of
 * other environments the code must not mention.
 *
 * The list is private: it is read from `repo-hygiene.local.json` (gitignored), so the public repo never contains it,
 * not even as hashes. It holds hash values (cyrb53, 53 bits), never the words themselves. Without the file the check is
 * skipped. To add a word: compute `cyrb53(word)` (lowercase; a word pair is written with one space) and add the hash
 * value, the length and the mode:
 * - `token`: a whole word,
 * - `prefix`: a word that starts like this,
 * - `substring`: anywhere in a word,
 * - `bigram`: two consecutive words (e.g. with a hyphen or space in between).
 */
export type DigestMode = "token" | "prefix" | "substring" | "bigram";
export interface ForbiddenDigest {
  digest: string;
  length: number;
  mode: DigestMode;
}

const LOCAL_LIST = join(import.meta.dirname, "repo-hygiene.local.json");

export const FORBIDDEN_DIGESTS: readonly ForbiddenDigest[] = existsSync(LOCAL_LIST)
  ? (JSON.parse(readFileSync(LOCAL_LIST, "utf8")) as ForbiddenDigest[])
  : [];

/** cyrb53: fast, non-cryptographic 53-bit hash (enough to avoid spelling out the words). */
export function cyrb53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/** One matcher per list: decides whether a line of text contains any of the forbidden words. */
export function makeMatcher(list: readonly ForbiddenDigest[]): (text: string) => boolean {
  const byMode = (mode: DigestMode) => list.filter((d) => d.mode === mode);
  const token = new Set(byMode("token").map((d) => d.digest));
  const bigram = new Set(byMode("bigram").map((d) => d.digest));
  const prefix = byMode("prefix");
  const substring = byMode("substring");
  return (text) => {
    const words = text.toLowerCase().split(/[^a-z0-9\u00e5\u00e4\u00f6]+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      if (token.has(cyrb53(w))) return true;
      if (i + 1 < words.length && bigram.size > 0 && bigram.has(cyrb53(`${w} ${words[i + 1]}`))) return true;
      for (const p of prefix) if (w.length >= p.length && cyrb53(w.slice(0, p.length)) === p.digest) return true;
      for (const s of substring) {
        for (let j = 0; j + s.length <= w.length; j++) if (cyrb53(w.slice(j, j + s.length)) === s.digest) return true;
      }
    }
    return false;
  };
}

const BINARY_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".ico", ".woff", ".woff2", ".gz", ".vsix"]);

const root = import.meta.dirname;

function trackedFiles(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
}

/** Returns "file:line" hits for file names and text content (binaries are skipped). */
export function findForbidden(
  files: readonly string[],
  read: (file: string) => string,
  list: readonly ForbiddenDigest[] = FORBIDDEN_DIGESTS,
): string[] {
  const matches = makeMatcher(list);
  const hits: string[] = [];
  for (const file of files) {
    if (matches(file)) hits.push(`${file}: file name`);
    if (BINARY_EXTENSIONS.has(extname(file).toLowerCase())) continue;
    const text = read(file);
    if (text.includes("\0")) continue; // unknown binary
    text.split("\n").forEach((line, i) => {
      if (matches(line)) hits.push(`${file}:${i + 1}`);
    });
  }
  return hits;
}

describe("repo hygiene", () => {
  // Made-up words, so the test doesn't need the real ones.
  const list: ForbiddenDigest[] = [
    { digest: cyrb53("zork"), length: 4, mode: "token" },
    { digest: cyrb53("quux"), length: 4, mode: "prefix" },
    { digest: cyrb53("xyzzy"), length: 5, mode: "substring" },
    { digest: cyrb53("foo bar"), length: 7, mode: "bigram" },
  ];

  it("finds the words in content and file names, in the right mode, and skips binaries", () => {
    const files: Record<string, string> = {
      "a.md": "Hello ZORK",
      "docs/zork-x.md": "ok",
      "b.png": "zork",
      "c.ts": "szork and zorks are fine",
      "d.ts": "quuxen\nfooxyzzybar\na foo-bar here\nfoo baz",
    };
    expect(findForbidden(Object.keys(files), (f) => files[f]!, list)).toEqual([
      "a.md:1",
      "docs/zork-x.md: file name",
      "d.ts:1",
      "d.ts:2",
      "d.ts:3",
    ]);
  });

  it("the private list, when present, consists only of hash values", () => {
    for (const e of FORBIDDEN_DIGESTS) expect(e.digest).toMatch(/^[0-9a-f]{14}$/);
  });

  // The private digest list is not in the repository, so without it this check cannot run: skipped, and the name
  // says why, so a skip is never mistaken for a pass. (CI doesn't fail on it.)
  const noList = FORBIDDEN_DIGESTS.length === 0;
  it.skipIf(noList)(
    noList
      ? "SKIPPED: no private digest list present (repo-hygiene.local.json), so tracked files were NOT scanned"
      : "no forbidden traces in tracked files (this file included)",
    () => {
      const hits = findForbidden(trackedFiles(), (f) => {
        try {
          return readFileSync(join(root, f), "utf8");
        } catch {
          return ""; // deleted but still in the git index
        }
      });
      expect(hits, `${hits.length} forbidden hits:\n${hits.join("\n")}`).toEqual([]);
    },
  );
});

// ---------------------------------------------------------------------------------------------------------
// English only: no Swedish letters and no Swedish machine identifiers written in ASCII, except in the translation files.

/** The Swedish letters, written as escapes so this file passes its own check. */
export const SWEDISH_LETTERS = /[\u00e5\u00e4\u00f6\u00c5\u00c4\u00d6]/;

/**
 * Swedish stems (ASCII spelling) that have no realistic English collision. Matched as whole words,
 * case-insensitively; camelCase and kebab/snake parts count as words (`ai-kvot`, `arendeId`, `<<<INNEHALL`).
 * This file is the only one allowed to spell them out.
 */
export const SWEDISH_STEMS: readonly string[] = [
  "arende", "arenden", "forslag", "brist", "brister", "saknas", "okand", "otydligt", "kvot", "godkant", "godkand",
  "avvisat", "avvisad", "granskning", "granska", "sammanfattning", "skrivlage", "innehall", "vantar", "installning",
  "installningar", "beskrivning", "acceptanskriterier", "reprosteg", "felfall", "testfall", "foralder", "otillganglig",
  "overbelastad", "provkorning", "mallsvar", "mallar", "barngenerator", "checklista", "formaterad", "chatt",
  "kommentar", "misslyckat", "olankade", "beroenden", "motsagelser", "tillganglighet", "sakerhet", "projektregler",
  "prioritet", "storlek", "uppgift", "uppgifter", "anvandare", "inloggning", "statistik", "kommentarer", "fragor",
  "titel", "beskrivningen",
];

/** Splits a line into lowercase words: on anything that isn't a letter or digit, and on camelCase humps. */
export function words(line: string): string[] {
  return line
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function makeStemMatcher(stems: readonly string[]): (line: string) => string | undefined {
  const set = new Set(stems.map((s) => s.toLowerCase()));
  return (line) => words(line).find((w) => set.has(w));
}

/**
 * Translation files: `extension/src/i18n/<lang>-*.ts` (or `<lang>.ts`) for a language other than English hold the UI in
 * that language. They are the only files that may.
 */
export function isTranslationFile(file: string): boolean {
  const m = /^extension\/src\/i18n\/([a-z]{2})(-[a-z0-9-]+)?\.ts$/.exec(file);
  return m !== null && m[1] !== "en";
}

/** "file:line: reason" hits for Swedish letters and stems in text content (binaries are skipped). */
export function findSwedish(
  files: readonly string[],
  read: (file: string) => string,
  stems: readonly string[] = SWEDISH_STEMS,
  self = "repo-hygiene.test.ts",
): string[] {
  const stem = makeStemMatcher(stems);
  const hits: string[] = [];
  for (const file of files) {
    if (BINARY_EXTENSIONS.has(extname(file).toLowerCase())) continue;
    const text = read(file);
    if (text.includes("\0")) continue; // unknown binary
    text.split("\n").forEach((line, i) => {
      if (SWEDISH_LETTERS.test(line)) hits.push(`${file}:${i + 1}: Swedish letter`);
      const w = file === self ? undefined : stem(line);
      if (w) hits.push(`${file}:${i + 1}: Swedish word "${w}"`);
    });
  }
  return hits;
}

describe("English only", () => {
  it("finds Swedish letters and whole-word stems in every casing and identifier style, and skips binaries", () => {
    const files: Record<string, string> = {
      "a.md": "Ett \u00e4rende\nplain English",
      "b.ts": 'const code = "ai-kvot";\nconst arendeId = 1;\nconst x = "<<<INNEHALL\\nINNEHALL>>>";',
      "c.ts": "status: 'Brist' | 'OKAND'\nconst fooBarSaknas = true;",
      "d.ts": "kvotient, arenden2, brists and chatty are other words\nchatT is camelCase for chat",
      "e.png": "\u00f6 arende",
      "f.css": ".ins-check.is-otydligt {}",
    };
    expect(findSwedish(Object.keys(files), (f) => files[f]!)).toEqual([
      "a.md:1: Swedish letter",
      'b.ts:1: Swedish word "kvot"',
      'b.ts:2: Swedish word "arende"',
      'b.ts:3: Swedish word "innehall"',
      'c.ts:1: Swedish word "brist"',
      'c.ts:2: Swedish word "saknas"',
      'f.css:1: Swedish word "otydligt"',
    ]);
  });

  it("covers inflected forms: kommentarer, fragor, uppgifter, uppgift, titel, beskrivningen", () => {
    const files = { "g.ts": "const kommentarer = [];\nfragor: 1\nuppgifterCount\nuppgift-id\nTITEL\nbeskrivningen_text\ntitle comments questions tasks description" };
    expect(findSwedish(Object.keys(files), (f) => files[f as keyof typeof files])).toEqual([
      'g.ts:1: Swedish word "kommentarer"',
      'g.ts:2: Swedish word "fragor"',
      'g.ts:3: Swedish word "uppgifter"',
      'g.ts:4: Swedish word "uppgift"',
      'g.ts:5: Swedish word "titel"',
      'g.ts:6: Swedish word "beskrivningen"',
    ]);
  });

  it("this file may list the stems but not use Swedish letters", () => {
    const self = { "repo-hygiene.test.ts": 'const s = ["arende", "kvot"];\n// \u00e5' };
    expect(findSwedish(Object.keys(self), (f) => self[f as keyof typeof self])).toEqual([
      "repo-hygiene.test.ts:2: Swedish letter",
    ]);
  });

  it("only the translation files under extension/src/i18n may hold another language", () => {
    expect(isTranslationFile("extension/src/i18n/sv-hub.ts")).toBe(true);
    expect(isTranslationFile("extension/src/i18n/sv.ts")).toBe(true);
    expect(isTranslationFile("extension/src/i18n/en-hub.ts")).toBe(false);
    expect(isTranslationFile("extension/src/i18n/en.ts")).toBe(false);
    // The per-entry bundles only import the translation files; they hold no text.
    expect(isTranslationFile("extension/src/i18n/sv/hub.ts")).toBe(false);
    expect(isTranslationFile("extension/src/i18n/sv-hub.test.ts")).toBe(false);
    expect(isTranslationFile("extension/src/hub/App.tsx")).toBe(false);
    expect(isTranslationFile("docs/sv-hub.ts")).toBe(false);
  });

  it("no Swedish letters or Swedish ASCII stems in tracked text files", () => {
    const ours = trackedFiles().filter((f) => !isTranslationFile(f));
    const hits = findSwedish(ours, (f) => {
      try {
        return readFileSync(join(root, f), "utf8");
      } catch {
        return ""; // deleted but still in the git index
      }
    });
    expect(hits, `${hits.length} Swedish hits:\n${hits.join("\n")}`).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Case folding for search and filter matching must not depend on the browser locale: in a Turkish locale a
// locale-less toLocaleLowerCase() turns "Issue" into "\u0131ssue", so a search for "issue" finds nothing.

const LOCALE_LESS_CASE = /\.toLocale(?:Lower|Upper)Case\(\s*\)/;

describe("locale-independent case folding", () => {
  it("no locale-less toLocaleLowerCase()/toLocaleUpperCase() in tracked source", () => {
    const hits: string[] = [];
    for (const file of trackedFiles()) {
      if (!/\.(?:ts|tsx|js|mjs)$/.test(file)) continue;
      let text: string;
      try {
        text = readFileSync(join(root, file), "utf8");
      } catch {
        continue; // deleted but still in the git index
      }
      text.split("\n").forEach((line, i) => {
        if (LOCALE_LESS_CASE.test(line)) hits.push(`${file}:${i + 1}`);
      });
    }
    expect(hits, `use toLowerCase()/toUpperCase() for matching:\n${hits.join("\n")}`).toEqual([]);
  });
});
