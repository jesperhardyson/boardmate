// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { sourceFiles, stripComments } from "../api/guard-utils";

// Guard: the code that handles AI keys never logs, stores them in the browser, or keeps them in component state.
const files = [...sourceFiles(__dirname), ...sourceFiles(join(__dirname, "../chat-local")), ...sourceFiles(join(__dirname, "../teststeps")).filter((f) => /local-test-steps|LocalGate/.test(f))];

test("the guard reads the files it should", () => {
  expect(files.map((f) => f.split("/").pop())).toEqual(expect.arrayContaining(["connection.ts", "ConnectionPanel.tsx", "local-test-steps.ts", "local-chat.ts"]));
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
