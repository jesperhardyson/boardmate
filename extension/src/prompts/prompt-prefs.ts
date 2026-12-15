/**
 * The field panel's personal choices (favorites, recently used, sort, view) in
 * the browser's localStorage. Only template IDs and timestamps are stored, never
 * content. Every read/write is in try/catch: if storage is missing or
 * throws (private mode, blocked, full) the panel works the same in memory.
 */

export type SortMode = "default" | "recent";

export interface PromptPrefs {
  favorites: string[];
  /** template ID → timestamp (ms) of the latest run. */
  recent: Record<string, number>;
  sort: SortMode;
  compact: boolean;
}

const PREFIX = "dt.prompts.";
const KEY = {
  favorites: `${PREFIX}favorites`,
  recent: `${PREFIX}recent`,
  sort: `${PREFIX}sort`,
  view: `${PREFIX}view`,
} as const;
/** The oldest runs are dropped above this cap so the key doesn't grow without limit. */
const MAX_RECENT = 200;

export type PrefsStorage = Pick<Storage, "getItem" | "setItem">;

/** The browser's localStorage, or undefined if the access itself throws. */
export function browserStorage(): PrefsStorage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function read(storage: PrefsStorage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(storage: PrefsStorage | undefined, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Storage is a convenience — the state still applies in memory.
  }
}

function parse(raw: string | null): unknown {
  if (raw == null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function loadPrefs(storage: PrefsStorage | undefined): PromptPrefs {
  const fav = parse(read(storage, KEY.favorites));
  const rec = parse(read(storage, KEY.recent));
  const recent: Record<string, number> = {};
  if (rec && typeof rec === "object" && !Array.isArray(rec)) {
    for (const [id, ts] of Object.entries(rec)) {
      if (typeof ts === "number" && Number.isFinite(ts)) recent[id] = ts;
    }
  }
  return {
    favorites: Array.isArray(fav) ? fav.filter((x): x is string => typeof x === "string") : [],
    recent,
    sort: read(storage, KEY.sort) === "recent" ? "recent" : "default",
    // List is the default (P1); only an explicit choice of Cards ("standard") gives cards.
    compact: read(storage, KEY.view) !== "standard",
  };
}

export function saveFavorites(storage: PrefsStorage | undefined, favorites: string[]): void {
  write(storage, KEY.favorites, JSON.stringify(favorites));
}

export function saveRecent(storage: PrefsStorage | undefined, recent: Record<string, number>): void {
  write(storage, KEY.recent, JSON.stringify(recent));
}

export function saveSort(storage: PrefsStorage | undefined, sort: SortMode): void {
  write(storage, KEY.sort, sort);
}

export function saveCompact(storage: PrefsStorage | undefined, compact: boolean): void {
  write(storage, KEY.view, compact ? "compact" : "standard");
}

/** Adds the run and keeps only the MAX_RECENT latest. */
export function withRun(recent: Record<string, number>, id: string, at: number): Record<string, number> {
  const next = { ...recent, [id]: at };
  const ids = Object.keys(next);
  if (ids.length <= MAX_RECENT) return next;
  ids.sort((a, b) => next[b]! - next[a]!);
  return Object.fromEntries(ids.slice(0, MAX_RECENT).map((k) => [k, next[k]!]));
}

/** "Recently used": run cards by latest run (descending), unused last in original order. */
export function orderByRecent<T extends { id: string }>(items: T[], recent: Record<string, number>): T[] {
  const used = items.filter((t) => recent[t.id] !== undefined);
  const unused = items.filter((t) => recent[t.id] === undefined);
  return [...used.sort((a, b) => recent[b.id]! - recent[a.id]!), ...unused];
}
