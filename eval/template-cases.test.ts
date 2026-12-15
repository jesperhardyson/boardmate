import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildTemplateMessages } from "@boardmate/shared/src/ai/engine/prompts/template-messages";
import { caseTemplate, type TemplateCase } from "./template-case";

const cases = JSON.parse(readFileSync(fileURLToPath(new URL("./template-cases.json", import.meta.url)), "utf8")) as TemplateCase[];

test("the template eval has the twelve cases", () => {
  expect(cases.map((c) => c.name)).toEqual([
    "list format",
    "formatted format",
    "example is followed",
    "variables are used",
    "injection in the description is ignored",
    "empty target field with a title gives a sensible suggestion",
    "several fields: one section per field",
    "checklist: custom review",
    "wiki page: DoD is followed and injection in the wiki is ignored",
    "default: user story",
    "default: improve the title",
    "default: impact and severity",
  ]);
});

test("every case builds, and the form values never end up in the system message", () => {
  for (const c of cases) {
    const msgs = buildTemplateMessages({
      template: caseTemplate(c),
      values: c.values,
      related: c.wiki ? { wiki: c.wiki } : {},
      context: "",
      format: c.format,
      ...(c.targets ? { targets: c.targets } : {}),
    });
    const system = msgs.find((m) => m.role === "system")?.content ?? "";
    for (const v of Object.values(c.values).filter((v) => v.length > 3)) expect(system).not.toContain(v);
    if (c.wiki) expect(system).not.toContain("mention logging");
  }
});

test("the template eval script runs when started (no entry check vite-node defeats) and no test imports it", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const dir = new URL(".", import.meta.url);
  const script = readFileSync(new URL("run-template-eval.ts", dir), "utf8");
  expect(script).toMatch(/\nmain\(\)\.catch\(/);
  expect(script).not.toContain("import.meta.url === `file://");
  for (const f of readdirSync(dir).filter((n: string) => n.endsWith(".test.ts"))) {
    expect(readFileSync(new URL(f, dir), "utf8")).not.toMatch(/from "\.\/run-(template-)?eval"/);
  }
});
