import { test, expect } from "vitest";
import { buildPathOptions } from "./path-options";

const data = { paths: ["P", "P\\S1", "P\\S2", "P\\S3"], current: "P\\S2", next: "P\\S3" };

test("iteration: current, next, the tree, known outside the tree, last the project default", () => {
  expect(buildPathOptions("iteration", data, ["P\\S1", "P\\Old"])).toEqual([
    { value: "P\\S2", group: "Current sprint" },
    { value: "P\\S3", group: "Next sprint" },
    { value: "P", group: "All" },
    { value: "P\\S1", group: "All" },
    { value: "P\\Old", group: "All" },
    { value: "", label: "Project default" },
  ]);
});

test("no duplicates: current and next aren't listed again in the tree", () => {
  const values = buildPathOptions("iteration", data, []).map((o) => o.value);
  expect(new Set(values).size).toBe(values.length);
});

test("data null: the known paths and the project default", () => {
  expect(buildPathOptions("iteration", null, ["P\\S1"])).toEqual([
    { value: "P\\S1", group: "All" },
    { value: "", label: "Project default" },
  ]);
});

test("area has no sprint group", () => {
  const options = buildPathOptions("area", { paths: ["P", "P\\Team"], current: "P\\Team" }, []);
  expect(options.some((o) => o.group === "Current sprint")).toBe(false);
  expect(options.map((o) => o.value)).toEqual(["P", "P\\Team", ""]);
});
