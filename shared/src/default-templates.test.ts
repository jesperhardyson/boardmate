import { expect, test } from "vitest";
import { DEFAULT_TEMPLATES } from "./default-templates";
import { STANDARD_TEMPLATE_META } from "./standard-templates";
import { sanitizeHtml } from "./sanitize-html";
import { FORM_VARIABLE_FIELDS, templateVariables } from "./prompt-templates";

const byId = (id: string) => DEFAULT_TEMPLATES.find((t) => t.id === id);
const used = (id: string) => {
  const t = byId(id);
  return t ? templateVariables(t.system, t.example ?? "").fixed : [];
};

test("the catalog is the metadata plus instruction, in the same order", () => {
  expect(DEFAULT_TEMPLATES.map((t) => t.id)).toEqual(STANDARD_TEMPLATE_META.map((t) => t.id));
  expect(DEFAULT_TEMPLATES.length).toBe(17);
  expect(new Set(DEFAULT_TEMPLATES.map((t) => t.id)).size).toBe(DEFAULT_TEMPLATES.length);
});

test("every built-in template uses only known variables, and the metadata states exactly which", () => {
  for (const t of DEFAULT_TEMPLATES) {
    const vars = templateVariables(t.system, t.example ?? "");
    expect(vars.unknown, t.id).toEqual([]);
    expect(vars.fields, t.id).toEqual([]);
    expect(vars.fixed.length, t.id).toBeGreaterThan(0);
    expect([...t.variables].sort(), t.id).toEqual([...vars.fixed].sort());
  }
});

test("the four original templates keep their id, variables and format (favorites and usage)", () => {
  expect(used("default-description").sort()).toEqual(["description", "parent", "title", "type"].sort());
  expect(used("default-acceptance").sort()).toEqual(["acceptance_criteria", "description", "title"].sort());
  expect(used("default-repro").sort()).toEqual(["description", "comments", "repro_steps", "title"].sort());
  expect(used("default-summary").sort()).toEqual(["description", "comments", "title"].sort());
  expect(byId("default-description")?.format).toBe("formatted");
  expect(byId("default-acceptance")?.format).toBe("list");
  expect(byId("default-repro")?.format).toBe("formatted");
  expect(byId("default-summary")?.format).toBe("text");
  for (const id of ["default-description", "default-acceptance", "default-repro", "default-summary"]) {
    expect(byId(id)?.feature, id).toBe(id.slice("default-".length));
    // They apply to all types, as before.
    expect(byId(id)?.categories, id).toBeUndefined();
  }
});

test("all except the summary have an example", () => {
  for (const t of DEFAULT_TEMPLATES) {
    if (t.id !== "default-summary") expect((t.example ?? "").trim().length, t.id).toBeGreaterThan(0);
  }
});

test("the format fits the target field: html roles, the title as text, text only without a target", () => {
  const htmlFields = [
    FORM_VARIABLE_FIELDS.description,
    FORM_VARIABLE_FIELDS.acceptance_criteria,
    FORM_VARIABLE_FIELDS.repro_steps,
  ];
  for (const t of DEFAULT_TEMPLATES) {
    if (t.target === undefined) {
      expect(t.format, t.id).toBe("text");
      expect(t.fallbackTarget, t.id).toBeUndefined();
    } else if (t.target === "System.Title") {
      expect(t.format, t.id).toBe("text");
    } else {
      expect(htmlFields, t.id).toContain(t.target);
    }
    if (t.fallbackTarget) expect(htmlFields, t.id).toContain(t.fallbackTarget);
  }
  expect(byId("default-description")?.target).toBe("System.Description");
  expect(byId("default-acceptance")?.target).toBe("Microsoft.VSTS.Common.AcceptanceCriteria");
  expect(byId("default-repro")?.target).toBe("Microsoft.VSTS.TCM.ReproSteps");
  expect(byId("default-summary")?.target).toBeUndefined();
});

test("no built-in template contradicts its output format", () => {
  for (const t of DEFAULT_TEMPLATES) {
    if (t.format === "formatted") expect(t.system.toLowerCase(), t.id).not.toContain("plain text");
    if (t.format === "formatted") expect(t.system.toLowerCase(), t.id).not.toContain("plain, formatted text");
  }
});

test("the examples follow the format: list and text without HTML, formatted only with allowlisted tags", () => {
  for (const t of DEFAULT_TEMPLATES) {
    const example = t.example ?? "";
    if (t.format === "list" || t.format === "text") expect(example, t.id).not.toMatch(/<[a-z/]/i);
    if (t.format === "formatted") expect(sanitizeHtml(example), t.id).toBe(example);
  }
});

test("formatted templates have no placeholders in angle brackets (they are stripped as tags); square brackets instead", () => {
  const notAllowedTag = /<(?!\/?(p|ul|ol|li|strong|em|b|i|h3|h4|code|pre|br)\b)\/?\p{L}/iu;
  for (const t of DEFAULT_TEMPLATES.filter((x) => x.format === "formatted")) {
    expect(t.system, t.id).not.toMatch(notAllowedTag);
  }
  // The guard catches what it should.
  expect("As a <role> I want").toMatch(notAllowedTag);
  expect("Answer with <p> and <strong>").not.toMatch(notAllowedTag);
});

test("every instruction has the work item's language rule; 'Answer ONLY' and 'never make up facts' are the engine's, said once", () => {
  for (const t of DEFAULT_TEMPLATES) {
    expect(t.system, t.id).toMatch(/Write in the same language as the work item's existing text; default to English\./);
    expect(t.system, t.id).not.toMatch(/Answer ONLY/);
    expect(t.system, t.id).not.toMatch(/make up facts/i);
  }
});

test("the built-in templates have no review; Insights covers 'Ready for sprint?' (decision 2026-10-20)", () => {
  expect(DEFAULT_TEMPLATES.some((t) => t.feature === "review" || t.format === "checklist")).toBe(false);
});

test("DEFAULT_TEMPLATE_TITLES has the original titles", async () => {
  const { DEFAULT_TEMPLATE_TITLES } = await import("./default-template-titles");
  for (const [id, title] of Object.entries(DEFAULT_TEMPLATE_TITLES)) {
    const t = byId(id);
    if (t) expect(t.title, id).toBe(title);
  }
});

test("the examples use a neutral product domain (a helpdesk's tickets), not a public-sector case register", () => {
  for (const d of DEFAULT_TEMPLATES) {
    if (!d.example) continue;
    expect(d.example, d.id).not.toMatch(/case officer|case number|\bcases?\b/i);
  }
  // Write description keeps its shape: one paragraph and a three-point list.
  const desc = DEFAULT_TEMPLATES.find((d) => d.id === "default-description")!.example!;
  expect(desc).toMatch(/^<p>[^<]+<\/p><ul>(<li>[^<]+<\/li>){3}<\/ul>$/);
});

test("the test case template writes only the purpose and preconditions; the steps go into Steps (T3)", () => {
  const tc = DEFAULT_TEMPLATES.find((d) => d.id === "default-test-case-steps")!;
  expect(tc.title).toBe("Write test purpose");
  expect(tc.system).toMatch(/purpose/);
  expect(tc.system).toMatch(/preconditions/i);
  expect(tc.system).toMatch(/never the steps/);
  expect(tc.example).not.toMatch(/<ol>|Steps/);
});
