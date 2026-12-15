import { test, expect } from "vitest";
import { isProjectOffError, PROJECT_NOT_ENABLED, PROJECT_OFF_CODE } from "./project-off";

test("isProjectOffError: the not-enabled error, a chunk with the code, or nothing else", () => {
  expect(isProjectOffError(new Error(PROJECT_NOT_ENABLED))).toBe(true);
  expect(isProjectOffError({ type: "error", code: PROJECT_OFF_CODE })).toBe(true);
  expect(isProjectOffError(new Error("Insights is turned off for this project"))).toBe(false);
  expect(isProjectOffError({ type: "error", message: "boom" })).toBe(false);
  expect(isProjectOffError(null)).toBe(false);
});
