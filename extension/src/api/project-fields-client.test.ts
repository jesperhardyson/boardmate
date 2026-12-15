import { test, expect } from "vitest";
import { parseProjectFields, STANDARD_EDITOR_FIELDS } from "./project-fields-client";

test("parseProjectFields keeps valid fields, including Custom.*, and drops invalid entries", () => {
  const fields = parseProjectFields([
    { refName: "Custom.Risk", name: "Risk", type: "html", types: ["Bug", "Custom type"] },
    { refName: "Custom.Code", name: "Code", type: "string", types: ["Custom type"] },
    { refName: "not a field!", name: "X", type: "html", types: [] },
    { refName: "Custom.Odd", name: "K", type: "bogus", types: [] },
    { refName: "Custom.Without", type: "html", types: [] },
    "junk",
  ]);
  expect(fields).toEqual([
    { refName: "Custom.Risk", name: "Risk", type: "html", types: ["Bug", "Custom type"] },
    { refName: "Custom.Code", name: "Code", type: "string", types: ["Custom type"] },
  ]);
  expect(parseProjectFields("junk")).toEqual([]);
});

test("the standard fields are description, acceptance criteria, repro steps (html) and title (string)", () => {
  expect(STANDARD_EDITOR_FIELDS.map((f) => [f.refName, f.type])).toEqual([
    ["System.Description", "html"],
    ["Microsoft.VSTS.Common.AcceptanceCriteria", "html"],
    ["Microsoft.VSTS.TCM.ReproSteps", "html"],
    ["System.Title", "string"],
  ]);
});
