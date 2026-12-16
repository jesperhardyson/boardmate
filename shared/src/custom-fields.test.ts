import { test, expect } from "vitest";
import { checkCustomFieldProposal, checkCustomFieldValue, fieldKindFor } from "./custom-fields";

const GUID_REF = "Custom.3f2a9c1e-7b4d-4e2a-9c1d-5e6f7a8b9c0d";

test("fieldKindFor: ADO's type and flags give the kind", () => {
  expect(fieldKindFor("html", {})).toBe("html");
  expect(fieldKindFor("string", {})).toBe("text");
  expect(fieldKindFor("string", { isPicklist: true })).toBe("pick");
  expect(fieldKindFor("integer", { isPicklist: true })).toBe("pick");
  expect(fieldKindFor("plainText", {})).toBe("multiline");
  expect(fieldKindFor("integer", {})).toBe("integer");
  expect(fieldKindFor("double", {})).toBe("number");
  expect(fieldKindFor("dateTime", {})).toBe("date");
  expect(fieldKindFor("boolean", {})).toBe("bool");
  expect(fieldKindFor("string", { isIdentity: true })).toBe("person");
  expect(fieldKindFor("treePath", {})).toBe("path");
  expect(fieldKindFor("history", {})).toBeNull();
  expect(fieldKindFor("guid", {})).toBeNull();
});

test("pick: case-insensitive match gives ADO's value; an unknown value gives an error listing the valid ones", () => {
  expect(checkCustomFieldValue("pick", "should", ["Must", "Should", "Could"])).toEqual({ ok: true, value: "Should" });
  const bad = checkCustomFieldValue("pick", "Maybe", ["Must", "Should", "Could"]);
  expect(bad).toEqual({ ok: false, error: 'the value "Maybe" does not exist. Valid: Must, Should, Could' });
  expect(checkCustomFieldValue("pick", "2", ["1", "2", "3"])).toEqual({ ok: true, value: "2" });
});

test("number and integer: decimal comma is accepted, text is rejected", () => {
  expect(checkCustomFieldValue("number", "2,5")).toEqual({ ok: true, value: 2.5 });
  expect(checkCustomFieldValue("number", " 13 ")).toEqual({ ok: true, value: 13 });
  expect(checkCustomFieldValue("number", "abc").ok).toBe(false);
  expect(checkCustomFieldValue("number", "").ok).toBe(false);
  expect(checkCustomFieldValue("integer", "3")).toEqual({ ok: true, value: 3 });
  expect(checkCustomFieldValue("integer", "3,5").ok).toBe(false);
});

test("date: YYYY-MM-DD becomes ISO; anything else is rejected", () => {
  expect(checkCustomFieldValue("date", "2026-11-01")).toEqual({ ok: true, value: "2026-11-01T00:00:00.000Z" });
  expect(checkCustomFieldValue("date", "1/11").ok).toBe(false);
  expect(checkCustomFieldValue("date", "2026-02-30").ok).toBe(false);
});

test("bool: yes/no and true/false", () => {
  expect(checkCustomFieldValue("bool", "yes")).toEqual({ ok: true, value: true });
  expect(checkCustomFieldValue("bool", "No")).toEqual({ ok: true, value: false });
  expect(checkCustomFieldValue("bool", "true")).toEqual({ ok: true, value: true });
  expect(checkCustomFieldValue("bool", "maybe").ok).toBe(false);
});

test("text: one line and at most 255 characters; multiline allows line breaks", () => {
  expect(checkCustomFieldValue("text", "Hello")).toEqual({ ok: true, value: "Hello" });
  expect(checkCustomFieldValue("text", "a\nb").ok).toBe(false);
  expect(checkCustomFieldValue("text", "x".repeat(256)).ok).toBe(false);
  expect(checkCustomFieldValue("multiline", "a\nb")).toEqual({ ok: true, value: "a\nb" });
});

test("checkCustomFieldProposal: accepts GUID fields, rejects wrong kind, wrong mode and pick outside allowed", () => {
  const base = { workItemId: 4, field: GUID_REF, fieldName: "Requirement level", kind: "pick", newValue: "Should", mode: "replace", allowed: ["Must", "Should"] };
  expect(checkCustomFieldProposal(base)).toEqual(base);
  expect(checkCustomFieldProposal({ ...base, newValue: "Maybe" })).toBeNull();
  expect(checkCustomFieldProposal({ ...base, kind: "magic" })).toBeNull();
  expect(checkCustomFieldProposal({ ...base, kind: "text", mode: "append", allowed: undefined })).toBeNull();
  expect(checkCustomFieldProposal({ ...base, kind: "html", mode: "append", newValue: "more", allowed: undefined })).toMatchObject({ mode: "append" });
  expect(checkCustomFieldProposal({ ...base, field: "Custom.X/../y" })).toBeNull();
  expect(checkCustomFieldProposal({ ...base, workItemId: 0 })).toBeNull();
});

test("checkCustomFieldProposal: keeps the card's revision when it is a positive integer, and drops any other", () => {
  const base = { workItemId: 4, field: GUID_REF, fieldName: "Level", kind: "number", newValue: "3", mode: "replace" };
  expect(checkCustomFieldProposal({ ...base, rev: 5 })).toEqual({ ...base, rev: 5 });
  for (const rev of [0, -1, 1.5, "5", null]) expect(checkCustomFieldProposal({ ...base, rev })).toEqual(base);
});

test("checkCustomFieldProposal: path is not accepted from the stream (the engine never sends path fields)", () => {
  expect(checkCustomFieldProposal({ workItemId: 4, field: "Custom.Path", fieldName: "S", kind: "path", newValue: "P\\A", mode: "replace" })).toBeNull();
});
