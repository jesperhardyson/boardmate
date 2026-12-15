import { test, expect } from "vitest";
import { cleanReplySuggestions, MAX_REPLY_SUGGESTIONS } from "./reply-suggestions";
import { CLIENT_FEATURES, knownClientFeatures } from "./dto";

test("at most three suggestions, in order", () => {
  expect(MAX_REPLY_SUGGESTIONS).toBe(3);
  expect(cleanReplySuggestions(["One", "Two", "Three", "Four"])).toEqual(["One", "Two", "Three"]);
});

test("2–100 characters after cleaning; too short and too long are silently dropped", () => {
  expect(cleanReplySuggestions(["a", "ok", "x".repeat(100), "y".repeat(101)])).toEqual(["ok", "x".repeat(100)]);
});

test("control characters and line breaks are removed, whitespace is collapsed and trimmed", () => {
  expect(cleanReplySuggestions(["  Show\nthe\u0000 blocked\t work items\r\n "])).toEqual(["Show the blocked work items"]);
  expect(cleanReplySuggestions(["Who‮owns​ them?"])).toEqual(["Whoowns them?"]);
});

test("markdown links become their text; images and bold disappear", () => {
  expect(cleanReplySuggestions(["Open [the work item](https://evil.example/x) now"])).toEqual(["Open the work item now"]);
  expect(cleanReplySuggestions(["Show ![image](https://x/y.png) **everything**"])).toEqual(["Show image everything"]);
});

test("duplicates (case-insensitive, after cleaning) are dropped; the first ones win", () => {
  expect(cleanReplySuggestions(["Show more", "show  MORE", "Something else"])).toEqual(["Show more", "Something else"]);
});

test("invalid input gives an empty list; non-strings are dropped", () => {
  expect(cleanReplySuggestions(undefined)).toEqual([]);
  expect(cleanReplySuggestions("Show more")).toEqual([]);
  expect(cleanReplySuggestions({ 0: "Show more" })).toEqual([]);
  expect(cleanReplySuggestions([1, null, { text: "x" }, "Show more"])).toEqual(["Show more"]);
});

test("looks at most at the first twenty entries (a huge list costs nothing)", () => {
  const many = [...Array(1000).fill("a"), "Show more"];
  expect(cleanReplySuggestions(many)).toEqual([]);
});

test("the suggestions capability is known", () => {
  expect(CLIENT_FEATURES).toContain("suggestions");
  const features = knownClientFeatures({ projectId: "p", messages: [], clientFeatures: ["suggestions"] });
  expect(features.has("suggestions")).toBe(true);
});
