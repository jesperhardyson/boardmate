import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { enclosingParens, sourceFiles, stripComments } from "./guard-utils";

// Guard: every header with a credential in extension/src (the ADO token, or an AI key in any provider's header)
// must have `redirect: "error"` in the SAME call — a redirect must throw, never
// be followed with the token. "The same call" = the innermost pair of parentheses around
// the header (the fetch call's argument list), after comments are removed.

/** Builds its headers apart from the call. Every request goes through fetchWithoutRedirect, and browser-safe.test.ts checks that at runtime. */
const SHARED_ALLOWED: Record<string, string> = { "openai-compatible.ts": "fetchWithoutRedirect forces redirect: error" };

/** Authorization headers whose enclosing call lacks `redirect: "error"`. */
function unguarded(source: string): number {
  const code = stripComments(source);
  let missing = 0;
  for (const m of code.matchAll(/(?:Authorization|"api-key"|"x-api-key")\s*:/g)) {
    const call = enclosingParens(code, m.index!);
    if (call === null || !/redirect\s*:\s*"error"/.test(call)) missing++;
  }
  return missing;
}

test("guard: every Authorization header in the extension has redirect: 'error' in the same call", () => {
  const root = join(__dirname, "..");
  const offenders = sourceFiles(root)
    .map((path) => ({ rel: relative(root, path), code: readFileSync(path, "utf8") }))
    .filter(({ code }) => unguarded(code) > 0)
    .map(({ rel }) => rel);
  expect(offenders).toEqual([]);
});

test("guard: the same holds for the AI code in shared/src/ai, which also runs in the browser", () => {
  const root = join(__dirname, "../../../shared/src/ai");
  const files = sourceFiles(root);
  expect(files.length).toBeGreaterThan(0);
  const offenders = files
    .map((path) => ({ rel: relative(root, path), code: readFileSync(path, "utf8") }))
    .filter(({ rel, code }) => !rel.startsWith("engine") && !(rel in SHARED_ALLOWED) && unguarded(code) > 0)
    .map(({ rel }) => rel);
  expect(offenders).toEqual([]);
});

/** A direct fetch call. Passing fetchFn on to adoFetch is not one. */
const directFetch = (source: string) => /(?<![\w])(?:fetch|fetchFn)\s*\(/.test(stripComments(source));

test("guard: the chat engine only reaches the network through adoFetch, which forces redirect: error", () => {
  const root = join(__dirname, "../../../shared/src/ai/engine");
  const files = sourceFiles(root).map((path) => ({ rel: relative(root, path), code: readFileSync(path, "utf8") }));
  expect(files.some(({ rel }) => rel === "ado-fetch.ts")).toBe(true);
  expect(files.filter(({ rel, code }) => rel !== "ado-fetch.ts" && directFetch(code)).map(({ rel }) => rel)).toEqual([]);
});

test("guard: the engine's fetch check sees direct calls, and accepts adoFetch", () => {
  expect(directFetch("await ctx.fetchFn(url, {});")).toBe(true);
  expect(directFetch("await fetch(url);")).toBe(true);
  expect(directFetch("await adoFetch(ctx.fetchFn, url, {});")).toBe(false);
  expect(directFetch("// await fetch(url);")).toBe(false);
});

test("guard: fixtures — a comment doesn't count, another call doesn't count, the right call is accepted", () => {
  const ok = 'await fetchFn(`https://x/${id}`, { headers: { Authorization: `Bearer ${t}` }, redirect: "error" });';
  const okWrapped = '(deps.fetchFn ?? fetch)(url, {\n  headers: { Authorization: `Bearer ${t}` },\n  redirect: "error",\n});';
  const inComment = 'await fetchFn(url, {\n  headers: { Authorization: `Bearer ${t}` },\n  // redirect: "error",\n});';
  const inBlockComment = 'await fetchFn(url, { headers: { Authorization: `Bearer ${t}` } /* redirect: "error" */ });';
  const otherCall =
    'await fetchFn(a, { headers: { Authorization: `Bearer ${t}` } });\nawait fetchFn(b, { headers: {}, redirect: "error" });';
  const spaced = 'await fetchFn(url, { headers: { Authorization : `Bearer ${t}` } });';
  expect(unguarded(ok)).toBe(0);
  expect(unguarded(okWrapped)).toBe(0);
  expect(unguarded(inComment)).toBe(1);
  expect(unguarded(inBlockComment)).toBe(1);
  expect(unguarded(otherCall)).toBe(1);
  expect(unguarded(spaced)).toBe(1);
  expect(unguarded('await fetchFn(url, { headers: { "api-key": k } });')).toBe(1);
  expect(unguarded('await fetchFn(url, { headers: { "x-api-key": k } });')).toBe(1);
  expect(unguarded('await fetchFn(url, { headers: { "api-key": k }, redirect: "error" });')).toBe(0);
});
