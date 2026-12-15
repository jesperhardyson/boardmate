import { test, expect } from "vitest";
import {
  FIXED_VARIABLES,
  FORM_VARIABLE_FIELDS,
  isFieldRef,
  MAX_CHILDREN,
  MAX_COMMENTS,
  MAX_COMMENTS_CHARS,
  MAX_VARIABLE_CHARS,
  TEMPLATE_FORMATS,
  templateVariables,
  toFieldValue,
} from "./prompt-templates";

// --- templateVariables ---

test("templateVariables finds fixed variables in order, without duplicates", () => {
  const used = templateVariables("Rewrite {{title}} and {{description}}. Again: {{title}}.");
  expect(used).toEqual({ fixed: ["title", "description"], fields: [], unknown: [] });
});

test("templateVariables tolerates spaces and casing", () => {
  const used = templateVariables("{{ title }} {{area}} {{  field}}");
  expect(used.fixed).toEqual(["title", "area", "field"]);
  expect(used.unknown).toEqual([]);
});

test("templateVariables parses field:<ref> and keeps the reference's casing", () => {
  const used = templateVariables("{{field:Custom.Risk}} {{ FIELD: Custom.Risk }} {{Field:Microsoft.VSTS.Common.Priority}}");
  expect(used.fields).toEqual(["Custom.Risk", "Microsoft.VSTS.Common.Priority"]);
  expect(used.fixed).toEqual([]);
});

test("templateVariables: an invalid reference and an unknown variable become unknown", () => {
  const used = templateVariables("{{unknown}} {{field:1abc}} {{field:a b}} {{ unknown }}");
  expect(used.unknown).toEqual(["unknown", "field:1abc", "field:a b"]);
  expect(used.fields).toEqual([]);
});

test("templateVariables reads several texts (system and example)", () => {
  const used = templateVariables("{{title}}", "{{children}} {{title}}");
  expect(used.fixed).toEqual(["title", "children"]);
});

test("templateVariables ignores {{ without closing or empty braces", () => {
  expect(templateVariables("{{title", "text }} {{", "{{ }}")).toEqual({ fixed: [], fields: [], unknown: [] });
});

test("templateVariables takes the innermost opening before the closing", () => {
  expect(templateVariables("{{ broken {{status}}").fixed).toEqual(["status"]);
});

test("templateVariables is linear even for pathological input", () => {
  const big = "{{".repeat(50_000) + "x".repeat(50_000) + "}}".repeat(50_000);
  const start = Date.now();
  templateVariables(big);
  expect(Date.now() - start).toBeLessThan(500);
});

test("constants and the allowlist of fixed variables", () => {
  expect(TEMPLATE_FORMATS).toEqual(["text", "list", "formatted", "checklist"]);
  expect(FIXED_VARIABLES).toContain("project_context");
  expect(FORM_VARIABLE_FIELDS.title).toBe("System.Title");
  expect(FORM_VARIABLE_FIELDS.acceptance_criteria).toBe("Microsoft.VSTS.Common.AcceptanceCriteria");
  expect([MAX_VARIABLE_CHARS, MAX_COMMENTS_CHARS, MAX_CHILDREN, MAX_COMMENTS]).toEqual([4000, 3000, 20, 5]);
});

// --- toFieldValue ---

test('toFieldValue("list") makes one bullet per line', () => {
  expect(toFieldValue("list", "a\nb")).toBe("<ul><li>a</li><li>b</li></ul>");
});

test('toFieldValue("list") removes leading -, * and • followed by whitespace, empty lines and escapes the text', () => {
  expect(toFieldValue("list", "- a & b\r\n\n  * <i>c</i>\n   \n•\td")).toBe(
    "<ul><li>a &amp; b</li><li>&lt;i&gt;c&lt;/i&gt;</li><li>d</li></ul>",
  );
});

test('toFieldValue("list") keeps a minus sign without whitespace', () => {
  expect(toFieldValue("list", "-5 degrees\n*x")).toBe("<ul><li>-5 degrees</li><li>*x</li></ul>");
});

test('toFieldValue("list") keeps ** at the start of a line', () => {
  expect(toFieldValue("list", "**Important:** x")).toBe("<ul><li>**Important:** x</li></ul>");
});

test('toFieldValue("list") without bullets gives an empty string', () => {
  expect(toFieldValue("list", "\n  \n")).toBe("");
});

test('toFieldValue("text") is textToHtml', () => {
  expect(toFieldValue("text", "a < b\nc")).toBe("a &lt; b<br>c");
});

test('toFieldValue("formatted") goes through the allowlist', () => {
  expect(toFieldValue("formatted", '<p style="x">a</p><script>x()</script>')).toBe("<p>a</p>");
});

test("exported from the package index", async () => {
  const index = await import("./index");
  expect(index.templateVariables).toBe(templateVariables);
  expect(index.toFieldValue).toBe(toFieldValue);
  expect(typeof index.sanitizeHtml).toBe("function");
  expect(typeof index.sanitizedTree).toBe("function");
});

test("isFieldRef accepts non-ASCII letters in custom fields, but no special characters", () => {
  expect(isFieldRef("Custom.Priorité")).toBe(true);
  expect(isFieldRef("Custom.Ñandú")).toBe(true);
  expect(isFieldRef("Microsoft.VSTS.Common.AcceptanceCriteria")).toBe(true);
  for (const bad of ["", "1Custom.X", "Custom X", "Custom/X", "Custom.X;y", "Custom.X}}", "../x", "Custom.X\n"]) {
    expect(isFieldRef(bad)).toBe(false);
  }
  expect(isFieldRef(`A${"b".repeat(127)}`)).toBe(true);
  expect(isFieldRef(`A${"b".repeat(128)}`)).toBe(false);
});

test("templateVariables recognizes {{field:Custom.Priorité}}", () => {
  const used = templateVariables("Level: {{field:Custom.Priorité}}");
  expect(used.fields).toEqual(["Custom.Priorité"]);
  expect(used.unknown).toEqual([]);
});

test("isFieldRef accepts GUID-named custom fields (Custom.<guid> with hyphens)", () => {
  expect(isFieldRef("Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d")).toBe(true);
  expect(templateVariables("{{field:Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d}}").fields).toEqual([
    "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d",
  ]);
  for (const bad of ["-Custom.X", "Custom.X/../y", "Custom X-1", "Custom.X}}"]) expect(isFieldRef(bad)).toBe(false);
});

test("{{wiki}} is a fixed variable", () => {
  expect(templateVariables("Follow the DoD in {{wiki}}.", "").fixed).toEqual(["wiki"]);
});
