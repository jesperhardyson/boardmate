import { expect, test } from "vitest";
import { buildChildGeneratorSystemPrompt, parseSuggestions } from "./child-generator-prompt";

// Seen live with GPT-4.1 mini: a pure action step came back with the "expected" key left out, which is not JSON.
const MISSING_EXPECTED_KEY = `[
  {
    "title": "Retry a failed notification",
    "description": "Checks that the system retries.",
    "steps": [
      {"action": "Turn off the phone's network", ""},
      {"action": "Mark the order as ready", "expected": "The notification fails to deliver"},
      {"action": "Turn the network back on", ""}
    ]
  },
  {
    "title": "Notification shows the store",
    "description": "Checks the content.",
    "steps": [{"action": "Mark an order as ready", "expected": "The notification names the store"}]
  }
]`;

test("a step whose expected key the model left out keeps the whole answer, with an empty expected result", () => {
  const s = parseSuggestions(MISSING_EXPECTED_KEY, 10);
  expect(s?.map((x) => x.title)).toEqual(["Retry a failed notification", "Notification shows the store"]);
  expect(s?.[0].steps).toEqual([
    { action: "Turn off the phone's network", expected: "" },
    { action: "Mark the order as ready", expected: "The notification fails to deliver" },
    { action: "Turn the network back on", expected: "" },
  ]);
});

test("the repair only adds a missing key: text inside a string is left as it is", () => {
  const raw = '[{"title": "Quote", "description": "Type {\\"a\\", \\"\\"} in the field", "steps": [{"action": "Go", ""}]}]';
  const s = parseSuggestions(raw, 10);
  expect(s?.[0].description).toBe('Type {"a", ""} in the field');
  expect(s?.[0].steps).toEqual([{ action: "Go", expected: "" }]);
});

test("an answer that is not JSON at all still gives null", () => {
  expect(parseSuggestions("Here are some ideas: write tests.", 10)).toBeNull();
  expect(parseSuggestions('[{"title": "A", "description": "B", ""}', 10)).toBeNull();
});

test("the test case format asks for both keys on every step, with an example of a pure action", () => {
  const p = buildChildGeneratorSystemPrompt("Test Case", 10, false, "Microsoft.TestCaseCategory");
  expect(p).toContain('{"action": "Open the app", "expected": ""}');
});
