// @vitest-environment node
import { test, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { ENTRIES, esbuildOptions } from "./build-config.mjs";
import { DEFAULT_TEMPLATES } from "@boardmate/shared/src/default-templates";

const extensionRoot = fileURLToPath(new URL(".", import.meta.url));

// Each entry loads in its own iframe in ADO (the work item form, the Boards
// hub, settings). The budget catches a heavy dependency sneaking in.
// Initial script (the entry's index.js) ≤ 30 KB; with the lazy parts ≤ GZIP_TOTAL_BUDGET_KB (history below)
// (decision 2026-10-20: plans in the chat are lazy code, ~6 KB, only loaded when a plan is shown).
const GZIP_BUDGET_KB = 30;
// (decision 2026-10-20: the chat's combined create cards and pickers, ~3 KB, and the work item card, ~2.6 KB, are lazy code
// only loaded when a card is shown; cap 54 → 62 KB so both fit. Initial script +0.6 KB, well under the cap.)
// (decision 2026-10-20: the usage views, ~4.6 KB, and the clients for usage and suggestion outcomes are lazy code
// only loaded when the Usage tab opens or a suggestion is decided; cap 62 → 68 KB; the hub's new layout with lazy views, # and @ suggestions and field cards: 68 → 76 KB.)
// (decision 2026-10-21: the cards for pull requests, code results, files and diff are lazy code only loaded when
// a code card is shown; cap 76 → 82 KB. Initial script unchanged.)
// (decision 2026-10-21: reply suggestions and test questions together: 82 → 84 KB.)
// (decision 2026-10-21: the list card, the project context help and the usage skeleton together: 84 → 86 KB.)
// (decision 2026-10-21: the work item card's sections and hiding repeated text, with margin for the image placeholders: 86 → 88 KB.)
// (decision 2026-10-21: the image placeholders (#94) and the new plan card (#96): 88 → 92 KB. A slimming round follows right away.)
// (2026-10-21, the slimming round: small lazy chunks loaded in the same situation were merged (the clients, the writers,
// the suggestion cards, the work item and code cards) — the hub 91.3 → 86.8 KB; cap 92 → 87 KB.)
// (decision 2026-10-21: markdown → HTML in the chat's field and create suggestions,
// the parser and the formatted preview, ~0.6 KB: the hub 86.8 → 87.4 KB; cap 87 → 88 KB.)
// (decision 2026-10-24: 88 → 90 KB for the field suggestions' duplicate check and upcoming code answers.
// The same day the markdown renderer moved out of the hub's initial script into a preloaded lazy chunk:
// initial 29.5 → 27.7 KB, total 87.8 → 88.6 KB.)
// (2026-10-26, slimming before the trial banner: the create and plan cards joined the proposal-cards chunk — all
// shown when the assistant proposes changes — so esbuild no longer splits their shared field-card code into separate
// chunks: the hub 89.8 → 86.4 KB, insights 87.5 → 84.1 KB. Cap unchanged.)
// (2026-10-26, the work item panel's redesign: the run view, the template engine and the AI stream client
// moved into the focus view's lazy chunk, and the run view's strings into en-panel-run.ts: the work item's initial
// script 29.6 → 26.7 KB, with lazy parts 36.5 → 37.7 KB. The new result dialog is its own entry, 12.9 KB.)
// (decision 2026-10-27: 90 → 92 KB after the UX redesign — the chat cards, the change table and
// the expandable plan steps put the hub at 89.98 KB, all of it in the lazy proposal-cards chunk; the hub's
// initial script stays at 29.25 KB.)
// (decision 2026-10-27: 92 → 96 KB for the Boardmate sidebar with Chat, Insights and
// Break down tabs. The sidebar's tabs share ONE lazy chunk (insights/tabs-entry.ts; separate lazy tabs split their
// shared modules into many small chunks), and host.ts's lazy template store moved to host-template-store.ts (its dynamic
// import gave every entry an unused chunk): insights 89.2 → 95.7 KB, initial 21.6 → 18.5 KB. The menu handler is its
// own entry, 3.9 KB.)
// (decision 2026-10-27: 96 → 97 KB for the org-shared Insights report (same revision = same score
// for everyone, validated on read since any user can write it): insights 95.7 → 96.5 KB. The pending bundle slimming
// is the next PR and lowers the cap again.)
// (bundle slimming 2026-10-27: code blocks ship with the lazy markdown renderer instead of a chunk of their own, since
// each small chunk is gzipped separately: insights 96.5 → 95.9 KB, hub 91.7 → 91.2 KB, hub initial 29.35 → 29.15 KB.
// Back to 96. Making ChatPanel's other small lazies static would push the hub's initial script past 30 KB.)
// (decision 2026-10-28: 96 → 97 KB for test steps in Break down: insights 95.9 → 96.2 KB.
// The steps dialog itself is its own entry (teststeps, 19.7 KB), never in the sidebar's chunk.)
// (decision 2026-10-28: 97 → 100 KB for the chat's ADO reach (comments, artifact links, test
// plans, pipelines; hub 91.9 → 97.0 KB) and the coming Analytics and wiki cards. Initial scripts stay ≤ 30 KB.)
// (decision 2026-10-28: 100 → 104 KB. Cards that stay with their status, their
// persistence and validation on restore, and the hub-only question card (its own lazy chunk) put the hub at 103.2 KB.
// Most of it is new lazy code (the card stack, the status frame, the question card ~2 KB); the card logic that moved out of
// ChatPanel lowered the hub's initial script 29.5 → 27.8 KB, which made room for ↑ recall.)
const GZIP_TOTAL_BUDGET_KB = 104;
// (decision 2026-10-28: the reach cards (comments, artifact links, test
// suites) and the new insight cards (wiki pages, Analytics charts) are in the sidebar's chat too. They ride in the hub's lazy
// proposal-cards chunk (one chunk instead of two: hub 99.1 → 97.9 KB) and the writers reuse the field writer's error
// helpers, but the sidebar still goes 97.0 → 103.3 KB: the reach cards alone (~4.4 KB) would have put it at ~101.5.
// The sidebar has its own cap of 104 KB (its initial script is 19.2 KB; the cards load when one is shown); every
// other entry keeps 100.)
// (decision 2026-10-28: the sidebar 104 → 106 KB for the cards that stay with
// their status and their persistence (105.9 KB). The sidebar doesn't announce "ask-user", so the question card isn't in
// its bundle, and it no longer bundles the test-question storage it never used.)
// (decision 2026-11-06: the hub 104 → 107 KB for the Help view (103.75 → 107.00 KB, no margin left: the
// next hub change needs slimming or a new decision). Help's script is its own lazy chunk that loads only when opened, and the
// hub's initial script went 27.94 → 28.28 KB. Help's CSS is built into the hub's index.css, which this budget doesn't measure.)
// (decision 2026-12-13: the sidebar 106 → 106.5 KB while the Insights tab could call either the hosted service or the
// browser, 0.03 KB in default builds (106.03 KB); temporary until the hosted service's clients were removed.)
// (decision 2026-12-14: the AI engine moved into the browser and the hosted service was removed, so
// every entry that uses AI carries it in its lazy parts (loaded the first time AI is used; the initial scripts are
// unchanged, all ≤ 30 KB). Measured: hub 206.2, insights 239.9, settings 165.1, collection 139.1 KB. Per-entry caps
// with a little margin; every other entry keeps 104. Slimming the engine is a separate task.)
// (decision 2026-12-16: Test connection in the AI connection panel, with the test module in the panel's chunk (a lazy
// chunk of its own split esbuild's runtime helpers into workitem's initial script, 29.89 → 30.00 KB). Measured: hub
// 208.7 → 210.05, collection 144.9 → 146.7, settings 168.0 → 169.4 KB; hub 210 → 211, collection 145 → 148.)
// (decision 2026-12-17: every string lookup reads the organization's translation first (Swedish UI): a few bytes per string
// table in every chunk. Measured: hub 210.5 → 211.1, settings 169.7 → 170.7 KB; hub 211 → 212, settings 170 → 171.
// The Swedish strings themselves are lazy chunks only Swedish organizations load, and aren't counted. Each entry then
// decides the language before its first render: collection measured 148.0 KB; collection 148 → 149. The organization
// page's Language setting and the standard templates' translated names: settings measured 171.1 KB; settings 171 → 172.
// The AI errors and the Insights rule results read by code in the page's language: hub 212.1, collection 149.1,
// insights 245.1 KB measured; hub 212 → 213, collection 149 → 150, insights 245 → 246.)
// (2026-12-19: the engine's messages in the page's language (i18n/en-engine.ts, lazy): settings measured 172.1, insights
// 246.1 KB; settings 172 → 173, insights 246 → 247.)
const ENTRY_TOTAL_BUDGET_KB = { hub: 213, insights: 247, settings: 173, collection: 150 };

const kb = (f) => gzipSync(f.contents).length / 1024;

/** Builds an entry (one build per entry, like build.mjs) and measures the output files. */
async function build(entry) {
  const result = await esbuild.build({
    ...esbuildOptions(entry),
    absWorkingDir: extensionRoot,
    write: false,
    metafile: true,
    logLevel: "silent",
  });
  const rel = (f) => f.path.slice(f.path.indexOf("/dist/") + 1);
  const byPath = new Map(result.outputFiles.map((f) => [rel(f), f]));
  return { metafile: result.metafile, byPath, entryPath: `dist/${entry}/index.js` };
}

/** Output files the entry reaches via imports; `lazy` includes dynamic import(). */
function reachable({ metafile, entryPath }, lazy) {
  const seen = new Set();
  const visit = (p) => {
    if (seen.has(p)) return;
    seen.add(p);
    for (const imp of metafile.outputs[p]?.imports ?? []) {
      if (imp.kind === "import-statement" || (lazy && imp.kind === "dynamic-import")) visit(imp.path);
    }
  };
  visit(entryPath);
  return [...seen];
}

/** A chunk that holds only translations (src/i18n/sv*): only organizations in that language load it. */
const isTranslationChunk = (b, p) => {
  const inputs = Object.keys(b.metafile.outputs[p]?.inputs ?? {});
  return inputs.length > 0 && inputs.every((i) => /src\/i18n\/sv[/.-]/.test(i));
};

// Translation chunks aren't counted (decision 2026-12-17): English organizations never load them, and a Swedish one
// loads one per page instead of nothing.
const total = (b, lazy) => reachable(b, lazy).filter((p) => !isTranslationChunk(b, p)).reduce((sum, p) => sum + kb(b.byPath.get(p)), 0);

test(`each entry's initial script (index.js + statically imported chunks) fits within ${GZIP_BUDGET_KB} KB gzip`, async () => {
  for (const e of ENTRIES) {
    const size = total(await build(e), false);
    expect(size, `${e}: ${size.toFixed(1)} KB gzip`).toBeLessThanOrEqual(GZIP_BUDGET_KB);
  }
}, 60_000);

test(`each entry including lazy parts fits within ${GZIP_TOTAL_BUDGET_KB} KB gzip (the sidebar: its own cap)`, async () => {
  for (const e of ENTRIES) {
    const size = total(await build(e), true);
    expect(size, `${e}: ${size.toFixed(1)} KB gzip total`).toBeLessThanOrEqual(ENTRY_TOTAL_BUDGET_KB[e] ?? GZIP_TOTAL_BUDGET_KB);
  }
}, 60_000);

test("the hub has lazy parts", async () => {
  const { byPath } = await build("hub");
  const lazy = [...byPath.keys()].filter((p) => p.startsWith("dist/chunks/") && p.endsWith(".js"));
  expect(lazy.length).toBeGreaterThan(0);
}, 30_000);

// Margin under the budget (30 KB). New hub features load lazily (lazyCard) instead of being
// put in the initial script. Decision 2026-10-19: 29 KB (temporarily 29.5 KB 2026-10-20; back to
// 29 KB when the suggestions' checks moved to the lazy cards). Decision 2026-10-21: 29.5 KB for
// AI error handling in the chat (the error row and status row are lazy; the error handling in the stream isn't).
test("the hub's initial script leaves margin under the cap (< 29.5 KB gzip)", async () => {
  const size = total(await build("hub"), false);
  expect(size, `hub: ${size.toFixed(1)} KB gzip`).toBeLessThan(29.5);
}, 30_000);

// The standard templates' instructions are only in lazy code: the field panel writes the prompt in its lazy run, and
// the settings page's startup script doesn't carry them.
test("the standard templates' instructions aren't in the field panel or the settings page's startup script", async () => {
  // A phrase from a standard instruction (shared/src/default-templates.ts).
  const phrase = "[role not stated";
  expect(DEFAULT_TEMPLATES.some((d) => d.system.includes(phrase))).toBe(true);
  const has = (b, p) => new TextDecoder().decode(b.byPath.get(p).contents).includes(phrase);
  const workitem = await build("workitem");
  expect(reachable(workitem, false).some((p) => has(workitem, p))).toBe(false);
  const settings = await build("settings");
  expect(reachable(settings, false).some((p) => has(settings, p))).toBe(false);
  expect(reachable(settings, true).some((p) => has(settings, p))).toBe(true);
}, 30_000);

test("the local chat engine is lazy code in the hub and the sidebar, never their startup scripts", async () => {
  // By module, not by text.
  for (const entry of ["hub", "insights"]) {
    const result = await build(entry);
    const inputs = (lazy) => reachable(result, lazy).flatMap((p) => Object.keys(result.metafile.outputs[p]?.inputs ?? {})).filter((i) => i.includes("src/chat-local/"));
    expect(inputs(true).length, entry).toBeGreaterThan(0);
    expect(inputs(false), entry).toEqual([]);
  }
}, 60_000);

test("the settings page reads its sources in the browser, in a lazy chunk", async () => {
  // The status, found lists, repos and wiki pages.
  const result = await build("settings");
  const local = reachable(result, true).flatMap((p) => Object.keys(result.metafile.outputs[p]?.inputs ?? {})).filter((i) => i.includes("src/docs-local/"));
  const initial = reachable(result, false).flatMap((p) => Object.keys(result.metafile.outputs[p]?.inputs ?? {})).filter((i) => i.includes("src/docs-local/"));
  expect(initial).toEqual([]);
  expect(local.length).toBeGreaterThan(0);
}, 30_000);

// The Swedish UI: each entry loads one translation chunk (src/i18n/sv/<entry>.ts) before its first render. It must hold a
// translation for every string file the entry can show, startup and lazy alike, or a Swedish page shows English holes.
test("every entry's Swedish chunk covers every string file in its build", async () => {
  for (const entry of ENTRIES) {
    const b = await build(entry);
    const inputs = (p) => Object.keys(b.metafile.outputs[p]?.inputs ?? {});
    const all = reachable(b, true).flatMap(inputs);
    // Code that reads a string file's translation without importing the file counts as that file.
    const readers = { "src/prompts/standard-names.ts": "src/i18n/en-standard-templates.ts" };
    const english = [...new Set([...all.filter((i) => /src\/i18n\/en(-[\w-]+)?\.ts$/.test(i)), ...all.flatMap((i) => readers[i] ?? [])])];
    const bundle = Object.keys(b.metafile.outputs).find((p) => inputs(p).includes(`src/i18n/sv/${entry}.ts`));
    expect(bundle, `${entry}: no chunk with src/i18n/sv/${entry}.ts`).toBeDefined();
    const swedish = new Set(inputs(bundle));
    const missing = english.map((i) => i.replace(/\/en(?=[-.])/, "/sv")).filter((sv) => !swedish.has(sv));
    expect(missing, entry).toEqual([]);
  }
}, 60_000);

test("no startup script carries Swedish strings", async () => {
  for (const entry of ENTRIES) {
    const b = await build(entry);
    const sv = reachable(b, false).flatMap((p) => Object.keys(b.metafile.outputs[p]?.inputs ?? {})).filter((i) => /src\/i18n\/sv[/.-]/.test(i));
    expect(sv, entry).toEqual([]);
  }
}, 60_000);
