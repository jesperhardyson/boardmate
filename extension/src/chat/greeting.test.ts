import { test, expect } from "vitest";
import { greetingLine, clientTimeLabel } from "./greeting";

const at = (iso: string) => new Date(iso); // local time in the test environment (TZ isn't set → parsed as local)

test.each([
  ["2026-10-20T07:30:00", "Good morning Anna!"],
  ["2026-10-20T13:00:00", "Hi Anna!"],
  ["2026-10-20T19:15:00", "Good evening Anna!"],
  ["2026-10-20T02:00:00", "Hi Anna!"],
])("time of day %s → %s", (iso, expected) => {
  expect(greetingLine(at(iso), "Anna")).toBe(expected);
});

test("Friday afternoon: almost the weekend", () => {
  expect(greetingLine(at("2026-10-23T14:00:00"), "Anna")).toBe("Hi Anna! Almost the weekend.");
});

test("weekend: have a nice weekend", () => {
  expect(greetingLine(at("2026-10-24T10:30:00"), "Anna")).toBe("Hi Anna! Have a nice weekend.");
});

test("without a name: greeting without a name", () => {
  expect(greetingLine(at("2026-10-20T07:30:00"), undefined)).toBe("Good morning!");
});

test("clientTimeLabel gives the weekday and time", () => {
  expect(clientTimeLabel(at("2026-10-23T15:42:00"))).toBe("Friday 15:42");
});
