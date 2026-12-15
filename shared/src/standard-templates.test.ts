import { expect, test } from "vitest";
import { FEATURES } from "./dto";
import {
  STANDARD_CATEGORIES,
  STANDARD_TEMPLATE_META,
  standardAppliesToCategory,
} from "./standard-templates";

test("the catalog covers every category and has templates for all types", () => {
  for (const c of STANDARD_CATEGORIES) {
    expect(STANDARD_TEMPLATE_META.some((t) => t.categories?.includes(c)), c).toBe(true);
  }
  expect(STANDARD_TEMPLATE_META.filter((t) => !t.categories).map((t) => t.id)).toEqual([
    "default-description",
    "default-acceptance",
    "default-repro",
    "default-summary",
    "default-title",
    "default-plain-language",
  ]);
});

test("ids are unique, start with default- and have an existing feature", () => {
  const ids = STANDARD_TEMPLATE_META.map((t) => t.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const t of STANDARD_TEMPLATE_META) {
    expect(t.id, t.id).toMatch(/^default-[a-z-]+$/);
    expect(FEATURES as readonly string[], t.id).toContain(t.feature);
    expect(t.title.length, t.id).toBeGreaterThan(0);
    expect(t.description.length, t.id).toBeGreaterThan(0);
  }
});

test("the generic templates come first for each role (Insights picks the first template for the role)", () => {
  for (const feature of ["description", "acceptance", "repro"] as const) {
    expect(STANDARD_TEMPLATE_META.find((t) => t.feature === feature)?.id).toBe(`default-${feature}`);
  }
});

test("standardAppliesToCategory: always without categories, otherwise only a known and matching category", () => {
  expect(standardAppliesToCategory({}, null)).toBe(true);
  expect(standardAppliesToCategory({ categories: [] }, undefined)).toBe(true);
  const requirement = { categories: ["Microsoft.RequirementCategory"] };
  expect(standardAppliesToCategory(requirement, "Microsoft.RequirementCategory")).toBe(true);
  expect(standardAppliesToCategory(requirement, "Microsoft.BugCategory")).toBe(false);
  expect(standardAppliesToCategory(requirement, null)).toBe(false);
  expect(standardAppliesToCategory(requirement, "")).toBe(false);
});

test("the short descriptions share one style: a verb first (\"Writes …\"), no vague \"from the input\"", () => {
  for (const t of STANDARD_TEMPLATE_META) {
    expect(t.description, t.id).toMatch(/^(Writes|Suggests|Summarizes|Explains|Compares|Describes|Keeps) /);
    expect(t.description, t.id).not.toContain("from the input");
    expect(t.description, t.id).toMatch(/\.$/);
  }
});
