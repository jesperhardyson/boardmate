import { test, expect } from "vitest";
import { FEEDBACK_MAX_MESSAGE, isFeedbackEmail, parseFeedbackRequest } from "./feedback";

const P = "11111111-2222-3333-4444-555555555555";

test("a minimal request: type and message (trimmed)", () => {
  expect(parseFeedbackRequest({ type: "bug", message: "  It broke  " })).toEqual({ type: "bug", message: "It broke" });
});

test("type must be bug, idea or other; message 1..FEEDBACK_MAX_MESSAGE characters after trimming", () => {
  for (const bad of [
    null,
    "x",
    {},
    { type: "praise", message: "x" },
    { type: "bug", message: "   " },
    { type: "bug", message: 42 },
    { type: "bug", message: "x".repeat(FEEDBACK_MAX_MESSAGE + 1) },
  ]) {
    expect(parseFeedbackRequest(bad), JSON.stringify(bad)?.slice(0, 60)).toBeNull();
  }
  expect(parseFeedbackRequest({ type: "other", message: "x".repeat(FEEDBACK_MAX_MESSAGE) })).not.toBeNull();
});

test("email is optional; when given it must look like an address (no spaces, newlines or angle brackets)", () => {
  expect(parseFeedbackRequest({ type: "idea", message: "m", email: " a.b@example.com " })).toMatchObject({ email: "a.b@example.com" });
  expect(parseFeedbackRequest({ type: "idea", message: "m", email: "" })).toEqual({ type: "idea", message: "m" });
  for (const bad of ["nope", "a@b", "a b@example.com", "a@example.com\nBcc: x@y.z", "<a@example.com>", `${"a".repeat(250)}@example.com`, 5]) {
    expect(parseFeedbackRequest({ type: "idea", message: "m", email: bad }), String(bad)).toBeNull();
  }
  expect(isFeedbackEmail("first.last+tag@sub.example.co")).toBe(true);
  expect(isFeedbackEmail("a@b")).toBe(false);
});

test("projectId must be a GUID when present", () => {
  expect(parseFeedbackRequest({ type: "bug", message: "m", projectId: P })).toMatchObject({ projectId: P });
  expect(parseFeedbackRequest({ type: "bug", message: "m", projectId: "../x" })).toBeNull();
});

test("technical details: known keys only, surface from the list, strings capped; unknown keys are dropped", () => {
  const r = parseFeedbackRequest({
    type: "bug",
    message: "m",
    technical: { version: "1.2.3", surface: "sidebar", userAgent: "UA/1.0", lastError: "Something failed", extra: "dropped" },
  });
  expect(r?.technical).toEqual({ version: "1.2.3", surface: "sidebar", userAgent: "UA/1.0", lastError: "Something failed" });
  const long = parseFeedbackRequest({ type: "bug", message: "m", technical: { userAgent: "u".repeat(2000), lastError: "e".repeat(2000) } });
  expect(long?.technical?.userAgent).toHaveLength(400);
  expect(long?.technical?.lastError).toHaveLength(500);
  expect(parseFeedbackRequest({ type: "bug", message: "m", technical: { surface: "elsewhere" } })).toBeNull();
  expect(parseFeedbackRequest({ type: "bug", message: "m", technical: { version: 3 } })).toBeNull();
  expect(parseFeedbackRequest({ type: "bug", message: "m", technical: "yes" })).toBeNull();
});

test("the work item content isn't a field: extra top-level keys are dropped", () => {
  expect(parseFeedbackRequest({ type: "bug", message: "m", workItem: { title: "secret" } })).toEqual({ type: "bug", message: "m" });
});
