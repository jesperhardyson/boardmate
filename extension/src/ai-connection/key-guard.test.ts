// @vitest-environment node
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, test } from "vitest";
import { sourceFiles, stripComments } from "../api/guard-utils";

// Guard: the code that handles AI keys never logs, stores them in the browser, or keeps them in component state.
// The list is derived: every non-test source file in extension/src and shared/src that mentions apiKey, so a new
// file that touches the key is covered without anyone remembering to add it here. The AI connection folder is
// always covered in full: its UI (the gate, the confirm card) handles the connection without naming apiKey.
const roots = [join(__dirname, ".."), join(__dirname, "../../../shared/src")];
const connectionFolder = sourceFiles(__dirname);
const files = [
  ...new Set([...connectionFolder, ...roots.flatMap((root) => sourceFiles(root)).filter((f) => /apiKey/i.test(stripComments(readFileSync(f, "utf8"))))]),
].sort();

test("the guard reads the files it should", () => {
  expect(files.map((f) => f.split("/").pop())).toEqual(expect.arrayContaining(["connection.ts", "ConnectionPanel.tsx", "local-test-steps.ts", "local-chat.ts"]));
});

test("the guard covers the whole AI connection folder, also the files that don't name apiKey", () => {
  expect(files).toEqual(expect.arrayContaining(connectionFolder));
  expect(files.map((f) => f.split("/").pop())).toEqual(expect.arrayContaining(["ConfirmCard.tsx", "ConnectionGate.tsx"]));
});

test("the guard covers every file that mentions apiKey, not just the AI connection folder", () => {
  const names = files.map((f) => relative(join(__dirname, "../../.."), f));
  expect(names).toEqual(expect.arrayContaining(["extension/src/collection/index.tsx", "shared/src/ai/openai-compatible.ts", "extension/src/insights-local/local-insights.ts"]));
});

test.each(files)("%s has no logging, browser storage or HTML injection", (file) => {
  const code = stripComments(readFileSync(file, "utf8"));
  expect(code).not.toMatch(/\bconsole\.|localStorage|sessionStorage|innerHTML|dangerouslySetInnerHTML/);
});

test.each(files)("%s never keeps the key in component state", (file) => {
  const code = stripComments(readFileSync(file, "utf8"));
  for (const m of code.matchAll(/useState[^;]*;/g)) expect(m[0]).not.toMatch(/apiKey/i);
  expect(code).not.toMatch(/const \[\s*(apiKey|key)\b/i);
});
