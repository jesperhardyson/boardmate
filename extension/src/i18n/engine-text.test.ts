// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { ADO_NOT_RESPONDING } from "@boardmate/shared/src/ai/engine/ado-fetch";
import { enEngine, inPageLanguage } from "./en-engine";

afterEach(() => {
  globalThis.__bmStrings = undefined;
});

// The engine's files whose messages reach the page.
const ENGINE = join(__dirname, "../../../shared/src");
const SOURCES = [
  "ai/engine/ado-fetch.ts",
  "ai/engine/breakdown/breakdown.ts",
  "ai/engine/workitem/create-proposed.ts",
  "create-proposal.ts",
  "ai/engine/insights/insights-run.ts",
  "ai/engine/prompts/complete-run.ts",
]
  .map((f) => readFileSync(join(ENGINE, f), "utf8"))
  .join("\n");

/** A template as the engine writes it: a {part} is a ${…} in its template literal. */
const asSource = (template: string) =>
  new RegExp(
    template
      .split(/(\{\w+\})/)
      .map((p) => (/^\{\w+\}$/.test(p) ? "\\$\\{[^}]+\\}" : p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
      .join(""),
  );

test("every English template is the engine's own text", () => {
  for (const [key, template] of Object.entries(enEngine)) {
    // The path messages start with the engine's PATH_LABEL ("The iteration", "The area").
    const own = template.replace(/^The (iteration|area) /, "{label} ");
    expect(SOURCES, key).toMatch(asSource(own));
  }
  expect(enEngine["engine.notResponding"]).toBe(ADO_NOT_RESPONDING);
  expect(SOURCES).toContain('const PATH_LABEL = { iteration: "The iteration", area: "The area" } as const;');
});

test("an engine message reads in the page's language, with its parts", () => {
  globalThis.__bmStrings = {
    engine: { "engine.notResponding": "Not responding (sv)", "engine.typeMissing": 'Type "{type}" missing; valid: {types} (sv)' },
  };
  expect(inPageLanguage(ADO_NOT_RESPONDING)).toBe("Not responding (sv)");
  expect(inPageLanguage('the type "Epic" is not in the project. Valid types: Bug, Task')).toBe('Type "Epic" missing; valid: Bug, Task (sv)');
  // A message the table lacks, or one without a translation, stays as it is.
  expect(inPageLanguage("something else")).toBe("something else");
  expect(inPageLanguage("invalid request")).toBe("invalid request");
});

test("an English page gets the message unchanged", () => {
  expect(inPageLanguage(ADO_NOT_RESPONDING)).toBe(ADO_NOT_RESPONDING);
});
