import { test, expect } from "vitest";
import { DEFAULT_TEMPLATES, templateVariables } from "@boardmate/shared";
import { STANDARD_TEMPLATES, inPageLanguage } from "./standard-templates";

test("the panel has the whole catalog, in the same order, with title and description", () => {
  expect(STANDARD_TEMPLATES.map((t) => t.id)).toEqual(DEFAULT_TEMPLATES.map((t) => t.id));
  for (const t of STANDARD_TEMPLATES) {
    expect(t.title.length).toBeGreaterThan(0);
    expect(t.description.length).toBeGreaterThan(0);
    expect(t.provenance).toBe("standard");
  }
});

test("the panel's copies never carry instruction or example, only metadata", () => {
  for (const t of STANDARD_TEMPLATES) {
    expect(t, t.id).not.toHaveProperty("system");
    expect(t, t.id).not.toHaveProperty("example");
  }
});

test("the client's metadata matches the engine's catalog: ID, format, targets, categories and variables", () => {
  for (const t of STANDARD_TEMPLATES) {
    const shared = DEFAULT_TEMPLATES.find((d) => d.id === t.id)!;
    expect(t.format, t.id).toBe(shared.format);
    expect(t.target, t.id).toBe(shared.target);
    expect(t.fallbackTarget, t.id).toBe(shared.fallbackTarget);
    expect(t.categories, t.id).toEqual(shared.categories);
    const vars = templateVariables(shared.system, shared.example ?? "");
    expect([...(t.variables?.fixed ?? [])].sort(), t.id).toEqual([...vars.fixed].sort());
  }
});

test("names follow the page's translation, per key; the instructions stay as they are", () => {
  const systemBefore = DEFAULT_TEMPLATES.map((d) => d.system);
  const description = () => inPageLanguage(STANDARD_TEMPLATES.find((x) => x.id === "default-description")!);
  expect(description().title).toBe("Write description");
  globalThis.__bmStrings = { "standard-templates": { "STANDARD_NAMES.default-description.title": "Description (sv)" } };
  try {
    expect(description().title).toBe("Description (sv)");
    // A key the translation lacks stays English.
    expect(description().description).toBe("Writes a complete description from the field's current content.");
    expect(DEFAULT_TEMPLATES.map((d) => d.system)).toEqual(systemBefore);
  } finally {
    globalThis.__bmStrings = undefined;
  }
});
