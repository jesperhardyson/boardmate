import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { enclosingCall, sourceFiles, stripComments } from "./guard-utils";

// Guard: every header with a credential in extension/src (the ADO token, or an AI key in any provider's header)
// must have `redirect: "error"` in the SAME call — a redirect must throw, never
// be followed with the token. "The same call" = the innermost pair of parentheses around
// the header (the fetch call's argument list), after comments are removed.

/** Builds its headers apart from the call. Every request goes through fetchWithoutRedirect, and browser-safe.test.ts checks that at runtime. */
const SHARED_ALLOWED: Record<string, string> = { "openai-compatible.ts": "fetchWithoutRedirect forces redirect: error" };

/**
 * Every way the code puts a credential in a request header: an object key (bare or quoted, any case), a
 * `headers.set/append("Authorization" | "api-key" | "x-api-key", …)` call, and `new Headers(…)` (which builds them
 * apart from the object literal).
 */
const CREDENTIAL_HEADER =
  /["'`]?\b(?:authorization|api-key|x-api-key)["'`]?\s*:|\.(?:set|append)\(\s*["'`](?:authorization|api-key|x-api-key)["'`]|\bnew\s+Headers\s*\(/gi;

/** The wrappers that set `redirect: "error"` themselves, after the caller's init, so the caller cannot turn it off
 * (shared/src/ai/engine/ado-fetch.ts; test-case-context.test.ts checks it at runtime). A header passed straight to one of them is guarded. */
const REDIRECT_SAFE_WRAPPERS = new Set(["adoFetch", "adoReadFetch"]);

/** Credential headers whose enclosing call lacks `redirect: "error"` and is not a redirect-safe wrapper. */
function unguarded(source: string): number {
  const code = stripComments(source);
  let missing = 0;
  for (const m of code.matchAll(CREDENTIAL_HEADER)) {
    const call = enclosingCall(code, m.index!);
    if (call === null) missing++;
    else if (!/redirect\s*:\s*["']error["']/.test(call.text) && !REDIRECT_SAFE_WRAPPERS.has(call.callee ?? "")) missing++;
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
const directFetch = (source: string) => {
  const code = stripComments(source);
  // `fetch(…)`, `fetchFn(…)`, and the wrapped forms `(deps.fetchFn ?? fetch)(…)` and `(fetch)(…)`.
  return /(?<![\w])(?:fetch|fetchFn)\s*\(/.test(code) || /\?\?\s*(?:[\w.]*\.)?fetch(?:Fn)?\s*\)\s*\(/.test(code) || /\(\s*(?:[\w.]*\.)?fetch(?:Fn)?\s*\)\s*\(/.test(code);
};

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
  expect(directFetch("await (ctx.fetchFn ?? fetch)(url, {});")).toBe(true);
  expect(directFetch("await (fetch)(url);")).toBe(true);
  expect(directFetch("await (fetchWithoutRedirect)(url);")).toBe(false);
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
  // Quoted keys, headers.set/append, and new Headers(…) count too.
  expect(unguarded('await fetchFn(url, { headers: { "Authorization": `Bearer ${t}` } });')).toBe(1);
  expect(unguarded("await fetchFn(url, { headers: { 'authorization': t } });")).toBe(1);
  expect(unguarded('await fetchFn(url, { headers: { "Authorization": t }, redirect: "error" });')).toBe(0);
  expect(unguarded('const h = new Headers(); h.set("Authorization", t); await fetchFn(url, { headers: h });')).toBeGreaterThan(0);
  expect(unguarded('headers.set("api-key", k); await fetchFn(url, { headers, redirect: "error" });')).toBe(1); // set outside the call
  expect(unguarded('await fetchFn(url, { headers: new Headers({ a: "b" }), redirect: "error" });')).toBe(0);
  expect(unguarded('await fetchFn(url, { headers: new Headers({ a: "b" }) });')).toBe(1);
  expect(unguarded('await (deps.fetchFn ?? fetch)(url, { headers: { "x-api-key": k } });')).toBe(1);
  expect(unguarded('await (deps.fetchFn ?? fetch)(url, { headers: { "x-api-key": k }, redirect: "error" });')).toBe(0);
  // Straight into adoFetch/adoReadFetch (which force redirect: "error") is guarded; any other wrapper is not.
  expect(unguarded("return adoReadFetch(ctx.fetchFn, url, { ...init, headers: { Authorization: `Bearer ${t}` } });")).toBe(0);
  expect(unguarded("await adoFetch(fetchFn, url, { headers: { Authorization: `Bearer ${t}` } });")).toBe(0);
  expect(unguarded("await myFetch(fetchFn, url, { headers: { Authorization: `Bearer ${t}` } });")).toBe(1);
  expect(unguarded("const init = buildInit({ headers: { Authorization: `Bearer ${t}` } }); await adoFetch(f, url, init);")).toBe(1);
});

/**
 * aiKeyHeaders (shared/src/ai/openai-compatible.ts) builds the AI key header apart from the call, so the same-call
 * check above can't see it. A file that uses it must reach the network only through fetchWithoutRedirect, which
 * forces redirect: "error": no direct fetch/fetchFn call at all.
 */
const keyHeadersUnguarded = (source: string) => /\baiKeyHeaders\b/.test(stripComments(source)) && directFetch(source);

test("guard: a file that builds AI key headers with aiKeyHeaders sends them only through fetchWithoutRedirect", () => {
  const repo = join(__dirname, "../../..");
  const files = [...sourceFiles(join(__dirname, "..")), ...sourceFiles(join(repo, "shared/src"))].filter((f) => !f.endsWith("openai-compatible.ts"));
  const users = files.filter((f) => /\baiKeyHeaders\b/.test(stripComments(readFileSync(f, "utf8"))));
  expect(users.map((f) => relative(repo, f))).toContain("extension/src/ai-connection/connection-test.ts");
  expect(users.filter((f) => keyHeadersUnguarded(readFileSync(f, "utf8"))).map((f) => relative(repo, f))).toEqual([]);
});

test("guard: fixtures — aiKeyHeaders with a direct fetch is flagged, through fetchWithoutRedirect it is not", () => {
  expect(keyHeadersUnguarded("const h = aiKeyHeaders(k, a, p); await fetch(url, { headers: h });")).toBe(true);
  expect(keyHeadersUnguarded("const h = aiKeyHeaders(k, a, p); await fetchFn(url, { headers: h });")).toBe(true);
  expect(keyHeadersUnguarded("await (deps.fetchFn ?? fetch)(url, { headers: aiKeyHeaders(k, a, p) });")).toBe(true);
  expect(keyHeadersUnguarded("const h = aiKeyHeaders(k, a, p); await fetchWithoutRedirect(fetchFn, url, { headers: h });")).toBe(false);
  expect(keyHeadersUnguarded("// aiKeyHeaders\nawait fetch(url);")).toBe(false);
});
