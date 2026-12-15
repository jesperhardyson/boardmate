import { test, expect } from "vitest";
import { checkFieldRoleMapping, resolveRole, suggestRole } from "./field-roles";
import type { FieldInfo } from "./custom-fields";

const GUID_REF = "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d";
const f = (refName: string, name: string, kind: FieldInfo["kind"]): FieldInfo => ({ refName, name, kind });

const AGILE_STORY = [
  f("System.Description", "Description", "html"),
  f("Microsoft.VSTS.Common.AcceptanceCriteria", "Acceptance Criteria", "html"),
  f("Microsoft.VSTS.Scheduling.StoryPoints", "Story Points", "number"),
  f("Microsoft.VSTS.Common.Priority", "Priority", "integer"),
];
const SCRUM_PBI = [f("System.Description", "Description", "html"), f("Microsoft.VSTS.Scheduling.Effort", "Effort", "number")];
const CMMI_REQ = [f("System.Description", "Description", "html"), f("Microsoft.VSTS.Scheduling.Size", "Size", "number")];
const BASIC_ISSUE = [f("System.Description", "Description", "html"), f("Microsoft.VSTS.Scheduling.Effort", "Effort", "number")];
const CUSTOM_REQ = [
  f("System.Description", "Description", "html"),
  f(GUID_REF, "Acceptance requirements", "html"),
  f("Custom.Estimate", "Estimate", "number"),
  f("Custom.Risk", "Risk", "html"),
];

test("size follows the type's standard fields, regardless of process (no process names)", () => {
  expect(suggestRole("size", AGILE_STORY)).toEqual({ ref: "Microsoft.VSTS.Scheduling.StoryPoints", source: "standard" });
  expect(suggestRole("size", SCRUM_PBI)).toEqual({ ref: "Microsoft.VSTS.Scheduling.Effort", source: "standard" });
  expect(suggestRole("size", CMMI_REQ)).toEqual({ ref: "Microsoft.VSTS.Scheduling.Size", source: "standard" });
});

test("name similarity on the display name (GUID reference) and the right kind", () => {
  expect(suggestRole("acceptance", CUSTOM_REQ)).toEqual({ ref: GUID_REF, source: "name" });
  expect(suggestRole("size", CUSTOM_REQ)).toEqual({ ref: "Custom.Estimate", source: "name" });
  // A number field never becomes a text role, and a Basic Issue has no repro steps or acceptance criteria.
  expect(suggestRole("acceptance", [f("Custom.Acceptance", "Acceptance", "number")])).toBeNull();
  expect(suggestRole("repro", BASIC_ISSUE)).toBeNull();
  expect(suggestRole("acceptance", BASIC_ISSUE)).toBeNull();
});

test("resolveRole: the admin's choice wins over the suggestion; null = none; a choice the type lacks is ignored", () => {
  const mapping = { Requirement: { acceptance: "Custom.Risk", size: null }, Bug: { repro: "Custom.Missing" } };
  expect(resolveRole("acceptance", "Requirement", CUSTOM_REQ, mapping)).toEqual({ ref: "Custom.Risk", source: "admin" });
  expect(resolveRole("size", "Requirement", CUSTOM_REQ, mapping)).toBeNull();
  expect(resolveRole("description", "requirement", CUSTOM_REQ, mapping)).toEqual({ ref: "System.Description", source: "standard" });
  expect(resolveRole("repro", "Bug", [f("Microsoft.VSTS.TCM.ReproSteps", "Repro Steps", "html")], mapping)).toEqual({
    ref: "Microsoft.VSTS.TCM.ReproSteps",
    source: "standard",
  });
  expect(resolveRole("size", "Requirement", CUSTOM_REQ, null)).toEqual({ ref: "Custom.Estimate", source: "name" });
});

test("checkFieldRoleMapping drops wrong shapes and unknown roles", () => {
  expect(checkFieldRoleMapping({ Requirement: { size: "Custom.X", unknown: "Y", repro: null, description: 5 } })).toEqual({
    Requirement: { size: "Custom.X", repro: null },
  });
  expect(checkFieldRoleMapping("hi")).toBeNull();
  expect(checkFieldRoleMapping({ Requirement: { size: "a/../b" } })).toEqual({ Requirement: {} });
});
