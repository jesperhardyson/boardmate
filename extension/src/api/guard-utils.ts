// Helpers for the source guards (redirect-guard.test.ts, key-guard.test.ts).
// Test-only: no app code imports this module, so it never reaches a bundle.

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Every .ts/.tsx source file under `dir`, test files excluded. */
export function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Removes comments (but not `//` in `https://`). */
export const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/** The innermost `open … close` pair around position `at` and where it starts, or null. */
function enclosingAt(code: string, at: number, open: string, close: string): { start: number; text: string } | null {
  let depth = 0;
  let start = -1;
  for (let i = at; i >= 0; i--) {
    if (code[i] === close) depth++;
    else if (code[i] === open) {
      if (depth === 0) {
        start = i;
        break;
      }
      depth--;
    }
  }
  if (start < 0) return null;
  depth = 0;
  for (let i = start; i < code.length; i++) {
    if (code[i] === open) depth++;
    else if (code[i] === close && --depth === 0) return { start, text: code.slice(start, i + 1) };
  }
  return null;
}

const enclosing = (code: string, at: number, open: string, close: string) => enclosingAt(code, at, open, close)?.text ?? null;

/** The innermost `( … )` around position `at` and the name of the function called with it (`a.b(` → "b"), or null. */
export function enclosingCall(code: string, at: number): { callee: string | null; text: string } | null {
  const found = enclosingAt(code, at, "(", ")");
  if (!found) return null;
  const callee = /([A-Za-z_$][\w$]*)\s*$/.exec(code.slice(0, found.start))?.[1] ?? null;
  return { callee, text: found.text };
}

/** The innermost `{ … }` around position `at` (the object literal), or null. */
export const enclosingBraces = (code: string, at: number) => enclosing(code, at, "{", "}");
