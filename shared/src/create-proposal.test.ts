import { test, expect } from "vitest";
import { checkCreateProposal } from "./create-proposal";
import { MAX_CREATE_TYPE_LENGTH } from "./dto";

test("checkCreateProposal: unusualParentType is kept trimmed (the server sets it for an unusual hierarchy)", () => {
  const check = checkCreateProposal({ type: "Task", title: "t", parentId: 41, unusualParentType: " Test Case " });
  expect(check).toEqual({ ok: true, proposal: { type: "Task", title: "t", parentId: 41, unusualParentType: "Test Case" } });
});

test.each([
  ["missing", undefined],
  ["empty", "  "],
  ["not text", 5],
  ["too long", "x".repeat(MAX_CREATE_TYPE_LENGTH + 1)],
])("checkCreateProposal: invalid unusualParentType (%s) is dropped without rejecting the suggestion", (_name, value) => {
  const check = checkCreateProposal({ type: "Task", title: "t", unusualParentType: value });
  expect(check).toEqual({ ok: true, proposal: { type: "Task", title: "t" } });
});
