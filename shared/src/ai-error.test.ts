import { test, expect } from "vitest";
import { isAiErrorCode } from "./ai-error";

test("isAiErrorCode accepts ai-not-configured", () => {
  expect(isAiErrorCode("ai-not-configured")).toBe(true);
  expect(isAiErrorCode("ai-configuration")).toBe(true);
  expect(isAiErrorCode("ai-nope")).toBe(false);
  expect(isAiErrorCode(undefined)).toBe(false);
});
