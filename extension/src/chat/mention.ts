/** A `#` or `@` waiting for a pick: where it is, the text after it up to the caret, and the character. */
export interface Mention {
  start: number;
  query: string;
  trigger: "#" | "@";
}

const MAX_QUERY = 40;

/**
 * The suggestion list's open query at the caret, or null. `#` (work items) and `@`
 * (people) only count at line start or after whitespace (never in an
 * email address), outside `` `code` ``. The query is at most 40 characters without leading
 * or trailing spaces:
 * - `#`: letters, digits and spaces; spaces only in text (`#12 hey` is a picked ID).
 * - `@`: also `.`, `-` and `'` (user names); `isPicked` closes after a name that was
 *   picked at that very `@` (`@Anna Svensson and` is a picked name followed by text).
 */
export function mentionAt(text: string, caret: number, isPicked?: (start: number, query: string) => boolean): Mention | null {
  const before = text.slice(0, caret);
  const start = Math.max(before.lastIndexOf("#"), before.lastIndexOf("@"));
  if (start < 0) return null;
  const trigger = before[start] as Mention["trigger"];
  if (start > 0 && !/\s/.test(before[start - 1])) return null;
  if ((before.slice(0, start).match(/`/g)?.length ?? 0) % 2 === 1) return null;
  const query = before.slice(start + 1);
  const allowed = trigger === "#" ? /^[\p{L}\p{N} ]*$/u : /^[\p{L}\p{N} .'-]*$/u;
  if (query.length > MAX_QUERY || !allowed.test(query)) return null;
  if (query.startsWith(" ") || query.endsWith(" ")) return null;
  if (trigger === "#" && /^\d/.test(query) && query.includes(" ")) return null;
  if (trigger === "@" && isPicked?.(start, query)) return null;
  return { start, query, trigger };
}

/** Replaces the query (up to the caret) with `insert` (e.g. `#42 ` or `@Anna Svensson `) and gives the caret's new position. */
export function replaceMention(text: string, m: Mention, caret: number, insert: string): { text: string; caret: number } {
  const rest = text.slice(caret).replace(/^ /, "");
  return { text: text.slice(0, m.start) + insert + rest, caret: m.start + insert.length };
}

const REF = /(?:^|(?<=\s))#(\d{1,9})\b/g;

/** Known `#id` in the text (after line start or whitespace), in order and without duplicates. */
export function referencedIds(text: string, known: (id: number) => boolean): number[] {
  const ids: number[] = [];
  for (const m of text.matchAll(REF)) {
    const id = Number(m[1]);
    if (known(id) && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * Picked people whose `@name` is in the text (after line start or whitespace), in
 * the map's order. The longest name wins: `@Anna Svensson` doesn't also count as `@Anna`.
 */
export function referencedPeople<P extends { displayName: string }>(text: string, people: ReadonlyMap<string, P>): P[] {
  let rest = text;
  const found = new Set<P>();
  for (const p of [...people.values()].sort((a, b) => b.displayName.length - a.displayName.length)) {
    const at = `@${p.displayName}`;
    for (let i = rest.indexOf(at); i >= 0; i = rest.indexOf(at, i + 1)) {
      const before = i === 0 || /\s/.test(rest[i - 1]);
      if (!before || /^[\p{L}\p{N}]/u.test(rest.slice(i + at.length))) continue;
      found.add(p);
      rest = rest.slice(0, i) + " ".repeat(at.length) + rest.slice(i + at.length); // not a second time
    }
  }
  return [...people.values()].filter((p) => found.has(p));
}

/** `isPicked` for mentionAt: the name picked at `@` at position `start` (followed by a space or alone). */
export function pickedQuery(picks: ReadonlyMap<number, string>): (start: number, query: string) => boolean {
  return (start, query) => {
    const name = picks.get(start);
    return name !== undefined && (query === name || query.startsWith(`${name} `));
  };
}
