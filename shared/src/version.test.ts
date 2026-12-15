import { test, expect } from "vitest";
import { PACKAGE_NAME } from "./index";

test("shared package exports its name", () => {
  expect(PACKAGE_NAME).toBe("boardmate-shared");
});
