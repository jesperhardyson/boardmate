import type { PathRef } from "@boardmate/shared";

// A module of its own: the chat builds the index in its initial script, while the renderer (markdown.tsx) is lazy code.

/** Known paths per first character, longest first (see buildPathIndex). */
export type PathIndex = ReadonlyMap<string, readonly PathRef[]>;

/** Indexes the paths on the first character, longest first, so the scanner only
 * tries a few candidates per position. A path that is both an iteration
 * and an area is linked as an iteration. Paths without a backslash (the project root, i.e.
 * the project name) are never linked — otherwise every mention of the project would
 * become a link to a board that probably doesn't exist. */
export function buildPathIndex(paths: Iterable<PathRef>): PathIndex {
  const byPath = new Map<string, PathRef>();
  for (const p of paths) {
    if (p.path.includes("\\") && (p.kind === "iteration" || !byPath.has(p.path))) byPath.set(p.path, p);
  }
  const index = new Map<string, PathRef[]>();
  for (const p of byPath.values()) {
    const list = index.get(p.path[0]) ?? [];
    list.push(p);
    index.set(p.path[0], list);
  }
  for (const list of index.values()) list.sort((a, b) => b.path.length - a.path.length);
  return index;
}
