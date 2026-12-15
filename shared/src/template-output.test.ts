import { test, expect } from "vitest";
import {
  sectionNames,
  checkRunnable,
  parseChecklist,
  parseSections,
  templateAppliesToType,
  validTemplateTargets,
  validTemplateTypes,
  validTemplateWikiPages,
} from "./template-output";

const FIELDS = [
  { ref: "System.Description", name: "Description" },
  { ref: "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d", name: "Acceptance criteria" },
];

test("parseSections: one section per known field name; unknown headings and text before the first heading are ignored", () => {
  const text = [
    "Here is the suggestion:",
    "### description",
    "Line 1",
    "Line 2",
    "### Unknown field",
    "must never be written",
    "### Acceptance criteria",
    "- Given …",
  ].join("\n");
  expect(parseSections(text, FIELDS)).toEqual({
    "System.Description": "Line 1\nLine 2",
    "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d": "- Given …",
  });
});

test("parseSections: a heading only counts at the start of a line; a missing section is missing from the result", () => {
  const text = "### Description\nSee ### Acceptance criteria in the text\n";
  expect(parseSections(text, FIELDS)).toEqual({ "System.Description": "See ### Acceptance criteria in the text" });
  expect(parseSections("", FIELDS)).toEqual({});
});

test("parseChecklist: [ok]/[missing]/[unclear] lines with an optional run id; everything else is ignored", () => {
  const text = [
    "Review:",
    "- [ok] The title is clear",
    "[missing] Acceptance criteria are missing (run: default-acceptance)",
    "* [UNCLEAR] The word \"fast\" is used",
    "[maybe] unknown marker",
  ].join("\n");
  expect(parseChecklist(text)).toEqual([
    { mark: "ok", text: "The title is clear" },
    { mark: "missing", text: "Acceptance criteria are missing", run: "default-acceptance" },
    { mark: "unclear", text: 'The word "fast" is used' },
  ]);
});

test("checkRunnable: only template ids from the list", () => {
  expect(checkRunnable("default-acceptance", ["default-acceptance"])).toBe("default-acceptance");
  expect(checkRunnable("made-up", ["default-acceptance"])).toBeUndefined();
  expect(checkRunnable(undefined, ["x"])).toBeUndefined();
});

test("templateAppliesToType: missing or empty types apply to all; case-insensitive", () => {
  expect(templateAppliesToType({}, "Bug")).toBe(true);
  expect(templateAppliesToType({ types: [] }, "Bug")).toBe(true);
  expect(templateAppliesToType({ types: ["bug"] }, "Bug")).toBe(true);
  expect(templateAppliesToType({ types: ["User Story"] }, "Bug")).toBe(false);
});

test("validTemplateTargets: 2–4 valid reference names, duplicates merged, otherwise undefined", () => {
  expect(validTemplateTargets(["A.B", "A.C", "A.B"])).toEqual(["A.B", "A.C"]);
  expect(validTemplateTargets(["A.B"])).toBeUndefined();
  expect(validTemplateTargets(["A.B", "not; ref"])).toBeUndefined();
  expect(validTemplateTargets(["A.B", "A.C", "A.D", "A.E", "A.F"])).toBeUndefined();
  expect(validTemplateTargets("A.B")).toBeUndefined();
});

test("validTemplateTypes: only non-empty strings up to the cap", () => {
  expect(validTemplateTypes(["Bug", 7, "", "x".repeat(200), "Requirement"])).toEqual(["Bug", "Requirement"]);
  expect(validTemplateTypes("Bug")).toBeUndefined();
});

test("sectionNames: cleans the names like the engine does, an empty name becomes the reference name, duplicates become unique", () => {
  expect(
    sectionNames([
      { ref: "Custom.A", name: "Risk #\n1" },
      { ref: "Custom.B", name: "  " },
      { ref: "Custom.C", name: "Status" },
      { ref: "Custom.D", name: "status" },
      { ref: "Custom.E", name: "x".repeat(150) },
    ]),
  ).toEqual([
    { ref: "Custom.A", name: "Risk 1" },
    { ref: "Custom.B", name: "Custom.B" },
    { ref: "Custom.C", name: "Status (Custom.C)" },
    { ref: "Custom.D", name: "status (Custom.D)" },
    { ref: "Custom.E", name: "x".repeat(100) },
  ]);
});

test("validTemplateWikiPages: 1–3 unique wiki references in the wiki source's form, otherwise undefined", () => {
  const ref = (s: string) => `wiki:${Buffer.from(s).toString("base64url")}`;
  expect(validTemplateWikiPages([ref("a"), ref("b"), ref("a")])).toEqual([ref("a"), ref("b")]);
  expect(validTemplateWikiPages([ref("a"), ref("b"), ref("c"), ref("d")])).toBeUndefined();
  expect(validTemplateWikiPages([])).toBeUndefined();
  expect(validTemplateWikiPages(["repo:x"])).toBeUndefined();
  expect(validTemplateWikiPages(["wiki:not base64!"])).toBeUndefined();
  expect(validTemplateWikiPages([`wiki:${"a".repeat(8100)}`])).toBeUndefined();
  expect(validTemplateWikiPages(ref("a"))).toBeUndefined();
});
