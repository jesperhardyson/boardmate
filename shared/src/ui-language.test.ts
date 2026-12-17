import { test, expect } from "vitest";
import { parseUiLanguage } from "./ui-language";

test("parseUiLanguage: only \"sv\" is Swedish", () => {
  expect(parseUiLanguage("sv")).toBe("sv");
  for (const x of ["en", "SV", "de", "", 1, null, undefined, {}, ["sv"]]) expect(parseUiLanguage(x)).toBe("en");
});
