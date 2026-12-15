import type { DiffLine } from "@boardmate/shared";

// Line-based diff for PR changes: Myers O(ND) after the common
// prefix and suffix are trimmed. If the difference is too large (more than MAX_EDIT_DISTANCE
// edits), the middle part is shown as removed and added instead.

/** Each side gets at most this many lines (the caller rejects larger files). */
export const MAX_DIFF_SIDE_LINES = 5000;
const MAX_EDIT_DISTANCE = 1500;

type Op = { kind: "ctx" | "add" | "del"; ai: number; bi: number };

/** The edit script for a[lo..] against b[lo..] (indexes are absolute). */
function myers(a: string[], b: string[], aLo: number, aHi: number, bLo: number, bHi: number): Op[] | null {
  const n = aHi - aLo;
  const m = bHi - bLo;
  const max = Math.min(n + m, MAX_EDIT_DISTANCE);
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[aLo + x] === b[bLo + y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) return backtrack(trace, n, m, aLo, bLo);
    }
  }
  return null;
}

function backtrack(trace: Int32Array[], n: number, m: number, aLo: number, bLo: number): Op[] {
  const ops: Op[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const snap = trace[d];
    const at = (k: number) => snap[k + d + 1];
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = d === 0 ? 0 : at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      ops.push({ kind: "ctx", ai: aLo + x, bi: bLo + y });
    }
    if (d === 0) break;
    if (x === prevX) ops.push({ kind: "add", ai: aLo + x, bi: bLo + prevY });
    else ops.push({ kind: "del", ai: aLo + prevX, bi: bLo + y });
    x = prevX;
    y = prevY;
  }
  return ops.reverse();
}

function editScript(a: string[], b: string[]): Op[] {
  let lo = 0;
  while (lo < a.length && lo < b.length && a[lo] === b[lo]) lo++;
  let aHi = a.length;
  let bHi = b.length;
  while (aHi > lo && bHi > lo && a[aHi - 1] === b[bHi - 1]) {
    aHi--;
    bHi--;
  }
  const ops: Op[] = [];
  for (let i = 0; i < lo; i++) ops.push({ kind: "ctx", ai: i, bi: i });
  const middle = myers(a, b, lo, aHi, lo, bHi);
  if (middle) ops.push(...middle);
  else {
    for (let i = lo; i < aHi; i++) ops.push({ kind: "del", ai: i, bi: lo });
    for (let j = lo; j < bHi; j++) ops.push({ kind: "add", ai: aHi, bi: j });
  }
  for (let i = 0; i < a.length - aHi; i++) ops.push({ kind: "ctx", ai: aHi + i, bi: bHi + i });
  return ops;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

/** Hunks with `context` lines around each change; changes closer than 2 × context are merged. */
export function lineDiff(a: string[], b: string[], context = 3): { hunks: DiffHunk[]; added: number; removed: number } {
  const ops = editScript(a, b);
  const changed = ops.map((o, i) => (o.kind === "ctx" ? -1 : i)).filter((i) => i >= 0);
  const hunks: DiffHunk[] = [];
  let g = 0;
  while (g < changed.length) {
    let last = g;
    while (last + 1 < changed.length && changed[last + 1] - changed[last] - 1 <= 2 * context) last++;
    const from = Math.max(0, changed[g] - context);
    const to = Math.min(ops.length - 1, changed[last] + context);
    const slice = ops.slice(from, to + 1);
    const oldLen = slice.filter((o) => o.kind !== "add").length;
    const newLen = slice.filter((o) => o.kind !== "del").length;
    const first = slice[0];
    const oldStart = oldLen === 0 ? first.ai : first.ai + 1;
    const newStart = newLen === 0 ? first.bi : first.bi + 1;
    hunks.push({
      header: `@@ -${oldStart},${oldLen} +${newStart},${newLen} @@`,
      lines: slice.map((o): DiffLine =>
        o.kind === "ctx"
          ? { kind: "ctx", old: o.ai + 1, new: o.bi + 1, text: a[o.ai] }
          : o.kind === "del"
            ? { kind: "del", old: o.ai + 1, text: a[o.ai] }
            : { kind: "add", new: o.bi + 1, text: b[o.bi] },
      ),
    });
    g = last + 1;
  }
  return {
    hunks,
    added: ops.filter((o) => o.kind === "add").length,
    removed: ops.filter((o) => o.kind === "del").length,
  };
}

/** Unified text: the header and the lines prefixed with " ", "+" or "-". */
export function unifiedText(hunks: DiffHunk[]): string {
  return hunks
    .map((h) => [h.header, ...h.lines.map((l) => (l.kind === "ctx" ? " " : l.kind === "add" ? "+" : "-") + l.text)].join("\n"))
    .join("\n");
}
