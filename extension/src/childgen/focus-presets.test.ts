import { test, expect } from "vitest";
import { MAX_FOCUS_LENGTH } from "@boardmate/shared";
import { combineFocus, focusPresetsFor, similarChild } from "./focus-presets";

test("focusPresetsFor follows the ADO category per the table", () => {
  expect(focusPresetsFor("Microsoft.RequirementCategory")).toEqual([
    "User flow",
    "Error handling",
    "UI",
    "Permissions",
    "Performance",
    "Accessibility",
    "Documentation",
  ]);
  expect(focusPresetsFor("Microsoft.TaskCategory")).toEqual([
    "Implementation",
    "Testing",
    "Code review",
    "Deployment",
    "Documentation",
    "Error handling",
  ]);
  expect(focusPresetsFor("Microsoft.TestCaseCategory")).toEqual([
    "Positive cases",
    "Negative cases",
    "Boundary values",
    "Permissions",
    "Regression",
    "Accessibility",
  ]);
  expect(focusPresetsFor("Microsoft.BugCategory")).toEqual(["Reproduction", "Root cause", "Regression test", "Error handling"]);
  const portfolio = ["First release (MVP)", "Risks", "Dependencies", "User value", "Follow-up"];
  expect(focusPresetsFor("Microsoft.FeatureCategory")).toEqual(portfolio);
  expect(focusPresetsFor("Microsoft.EpicCategory")).toEqual(portfolio);
});

test("an unknown or missing category gives the general set", () => {
  const general = ["Error handling", "Testing", "Security", "Accessibility", "Performance", "Documentation"];
  expect(focusPresetsFor(undefined)).toEqual(general);
  expect(focusPresetsFor("Custom.Unknown")).toEqual(general);
  expect(focusPresetsFor("toString")).toEqual(general);
});

test("combineFocus cuts at the engine's cap, so a long free text isn't rejected", () => {
  expect(combineFocus(["Testing"], "x".repeat(5000))).toHaveLength(MAX_FOCUS_LENGTH);
});

test("combineFocus joins selected chips and free text", () => {
  expect(combineFocus(["Testing", "Error handling"], "  focus on the API  ")).toBe("Testing, Error handling — focus on the API");
  expect(combineFocus(["Testing"], "")).toBe("Testing");
  expect(combineFocus([], "just text")).toBe("just text");
  expect(combineFocus([], "  ")).toBe("");
});

test("similarChild: ≥ 0.8 Jaccard on words, lowercase and without punctuation", () => {
  const existing = [
    { id: 4, type: "Task", title: "Write unit tests for login", state: "New" },
    { id: 5, type: "Task", title: "Document API:v2", state: "New" },
  ];
  expect(similarChild("Write unit tests for login!", existing)?.id).toBe(4);
  expect(similarChild("write UNIT TESTS for the login page", existing)).toBeUndefined(); // 5/7 ≈ 0.71
  expect(similarChild("Document API v2", existing)?.id).toBe(5);
  expect(similarChild("Something else entirely", existing)).toBeUndefined();
  expect(similarChild("", existing)).toBeUndefined();
});
