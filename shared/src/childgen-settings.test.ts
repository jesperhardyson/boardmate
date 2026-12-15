import { test, expect } from "vitest";
import { checkGeneratorOptions, DEFAULT_GENERATOR_OPTIONS, MAX_SUGGESTION_CHOICES } from "./childgen-settings";
import { MAX_SUGGESTIONS_PER_GENERATION } from "./dto";

test("old documents without the options (only pairs) give the defaults", () => {
  expect(checkGeneratorOptions({ pairs: [] })).toEqual(DEFAULT_GENERATOR_OPTIONS);
  expect(checkGeneratorOptions(undefined)).toEqual(DEFAULT_GENERATOR_OPTIONS);
  expect(checkGeneratorOptions("x")).toEqual(DEFAULT_GENERATOR_OPTIONS);
  expect(DEFAULT_GENERATOR_OPTIONS).toEqual({ maxSuggestions: MAX_SUGGESTIONS_PER_GENERATION, inheritPaths: true });
});

test("valid values are kept", () => {
  expect(checkGeneratorOptions({ maxSuggestions: 5, inheritPaths: false })).toEqual({ maxSuggestions: 5, inheritPaths: false });
});

test("invalid values give the default field by field; the cap can never be exceeded", () => {
  for (const bad of [0, -1, 2.5, MAX_SUGGESTIONS_PER_GENERATION + 1, 1000, "5", null]) {
    expect(checkGeneratorOptions({ maxSuggestions: bad, inheritPaths: false })).toEqual({
      maxSuggestions: MAX_SUGGESTIONS_PER_GENERATION,
      inheritPaths: false,
    });
  }
  expect(checkGeneratorOptions({ maxSuggestions: 3, inheritPaths: "no" })).toEqual({ maxSuggestions: 3, inheritPaths: true });
});

test("the choices in settings are within the cap and end with the cap (default)", () => {
  expect(MAX_SUGGESTION_CHOICES.every((n) => n >= 1 && n <= MAX_SUGGESTIONS_PER_GENERATION)).toBe(true);
  expect(MAX_SUGGESTION_CHOICES.at(-1)).toBe(MAX_SUGGESTIONS_PER_GENERATION);
});
