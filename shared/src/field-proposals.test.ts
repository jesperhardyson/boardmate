import { test, expect } from "vitest";
import {
  addTag,
  checkFieldProposal,
  fieldProposalValue,
  joinTitle,
  MAX_ALLOWED_STATES,
  parseTags,
  PROPOSAL_FIELDS,
  proposalFieldKind,
  removeTag,
} from "./field-proposals";

test("the ten suggestion fields each have a kind", () => {
  expect(PROPOSAL_FIELDS).toEqual([
    "System.Description",
    "Microsoft.VSTS.Common.AcceptanceCriteria",
    "Microsoft.VSTS.TCM.ReproSteps",
    "System.Title",
    "System.Tags",
    "System.State",
    "Microsoft.VSTS.Common.Priority",
    "System.AssignedTo",
    "System.IterationPath",
    "System.AreaPath",
  ]);
  expect(proposalFieldKind("System.Description")).toBe("html");
  expect(proposalFieldKind("System.Title")).toBe("text");
  expect(proposalFieldKind("System.Tags")).toBe("tags");
  expect(proposalFieldKind("System.State")).toBe("state");
  expect(proposalFieldKind("Microsoft.VSTS.Common.Priority")).toBe("priority");
  expect(proposalFieldKind("System.AssignedTo")).toBe("person");
  expect(proposalFieldKind("System.IterationPath")).toBe("path");
  expect(proposalFieldKind("System.AreaPath")).toBe("path");
  expect(proposalFieldKind("System.History")).toBeNull();
  expect(proposalFieldKind("toString")).toBeNull();
  expect(MAX_ALLOWED_STATES).toBe(30);
});

test("title: trimmed, whitespace collapsed, ≤ 255, replace and append", () => {
  expect(checkFieldProposal("System.Title", "replace", "  New\n title ")).toEqual({ ok: true, value: "New title" });
  expect(checkFieldProposal("System.Title", "append", " 123 ")).toEqual({ ok: true, value: "123" });
  expect(checkFieldProposal("System.Title", "replace", "x".repeat(255)).ok).toBe(true);
  expect(checkFieldProposal("System.Title", "replace", "x".repeat(256)).ok).toBe(false);
  expect(checkFieldProposal("System.Title", "replace", "   ").ok).toBe(false);
  expect(checkFieldProposal("System.Title", "add", "x").ok).toBe(false);
});

test("title append: live title + space + addition, an empty title gives only the addition", () => {
  expect(joinTitle("Sign in", "123")).toBe("Sign in 123");
  expect(joinTitle("Sign in  ", " 123 ")).toBe("Sign in 123");
  expect(joinTitle("", "123")).toBe("123");
  expect(joinTitle("  ", "123")).toBe("123");
});

test("title append: the live title's inner whitespace is untouched, only the addition is made one line", () => {
  expect(joinTitle("A  B\tC ", " 1\n 2 ")).toBe("A  B\tC 1 2");
});

test("tags: one tag, trimmed, 1–100 characters, no semicolon, only add/remove", () => {
  expect(checkFieldProposal("System.Tags", "add", "  Frontend ")).toEqual({ ok: true, value: "Frontend" });
  expect(checkFieldProposal("System.Tags", "remove", "Frontend").ok).toBe(true);
  expect(checkFieldProposal("System.Tags", "add", "a;b").ok).toBe(false);
  expect(checkFieldProposal("System.Tags", "add", "").ok).toBe(false);
  expect(checkFieldProposal("System.Tags", "add", "x".repeat(100)).ok).toBe(true);
  expect(checkFieldProposal("System.Tags", "add", "x".repeat(101)).ok).toBe(false);
  expect(checkFieldProposal("System.Tags", "replace", "x").ok).toBe(false);
  expect(checkFieldProposal("System.Tags", "append", "x").ok).toBe(false);
});

test("tags: the live value is parsed semicolon-separated, add/remove case-insensitive, others untouched", () => {
  expect(parseTags("")).toEqual([]);
  expect(parseTags(" a ;b;; C ")).toEqual(["a", "b", "C"]);
  expect(addTag("a; b", "c")).toBe("a; b; c");
  expect(addTag("", "c")).toBe("c");
  expect(addTag("a; B", "b")).toBeNull(); // already exists
  expect(removeTag("a; Frontend; c", "frontend")).toBe("a; c");
  expect(removeTag("a", "A")).toBe("");
  expect(removeTag("a; c", "b")).toBeNull(); // missing
});

test("state: only replace, trimmed text", () => {
  expect(checkFieldProposal("System.State", "replace", " Active ")).toEqual({ ok: true, value: "Active" });
  expect(checkFieldProposal("System.State", "replace", "").ok).toBe(false);
  expect(checkFieldProposal("System.State", "append", "Active").ok).toBe(false);
  expect(checkFieldProposal("System.State", "replace", "x".repeat(129)).ok).toBe(false);
});

test("priority: only replace, integer 1–4", () => {
  for (const v of ["1", "2", " 3 ", "4"]) {
    expect(checkFieldProposal("Microsoft.VSTS.Common.Priority", "replace", v)).toEqual({ ok: true, value: v.trim() });
  }
  for (const v of ["0", "5", "2.5", "two", "", "-1", "02"]) {
    expect(checkFieldProposal("Microsoft.VSTS.Common.Priority", "replace", v).ok).toBe(false);
  }
  expect(checkFieldProposal("Microsoft.VSTS.Common.Priority", "append", "2").ok).toBe(false);
});

test("the html fields: replace and append as before, an empty addition is rejected", () => {
  expect(checkFieldProposal("System.Description", "replace", "")).toEqual({ ok: true, value: "" });
  expect(checkFieldProposal("System.Description", "append", "x")).toEqual({ ok: true, value: "x" });
  expect(checkFieldProposal("System.Description", "append", "  ").ok).toBe(false);
  expect(checkFieldProposal("System.Description", "add", "x").ok).toBe(false);
});

test("an unknown field is rejected", () => {
  expect(checkFieldProposal("System.History", "replace", "x")).toEqual({
    ok: false,
    error: "the field is not supported for suggestions",
  });
});

test("exported from the package index", async () => {
  const index = await import("./index");
  expect(index.checkFieldProposal).toBe(checkFieldProposal);
});

test("fieldProposalValue: the same rules without error texts (null = not accepted)", () => {
  expect(fieldProposalValue("System.Title", "append", " 1\n2 ")).toBe("1 2");
  expect(fieldProposalValue("System.Tags", "add", "a;b")).toBeNull();
  expect(fieldProposalValue("System.Tags", "replace", "a")).toBeNull();
  expect(fieldProposalValue("Microsoft.VSTS.Common.Priority", "replace", " 2 ")).toBe("2");
  expect(fieldProposalValue("System.History", "replace", "x")).toBeNull();
  for (const [f, m, v] of [
    ["System.Title", "replace", "x".repeat(256)],
    ["System.State", "append", "Active"],
    ["System.Description", "append", " "],
  ] as const) {
    expect(fieldProposalValue(f, m, v)).toBeNull();
    expect(checkFieldProposal(f, m, v).ok).toBe(false);
  }
});

test("the error texts mention the actual limits (string literals, not templates)", async () => {
  const { MAX_TITLE_LENGTH } = await import("./dto");
  const { MAX_TAG_LENGTH } = await import("./field-proposals");
  const title = checkFieldProposal("System.Title", "replace", "x".repeat(MAX_TITLE_LENGTH + 1));
  const tag = checkFieldProposal("System.Tags", "add", "x".repeat(MAX_TAG_LENGTH + 1));
  expect(!title.ok && title.error).toContain(`1–${MAX_TITLE_LENGTH} characters`);
  expect(!tag.ok && tag.error).toContain(`1–${MAX_TAG_LENGTH} characters`);
});

test("assigned to: uniqueName as one line, trimmed, ≤ 256 characters; empty = remove assignment; only replace", () => {
  expect(checkFieldProposal("System.AssignedTo", "replace", "  anna@contoso.com ")).toEqual({ ok: true, value: "anna@contoso.com" });
  expect(checkFieldProposal("System.AssignedTo", "replace", "")).toEqual({ ok: true, value: "" });
  expect(checkFieldProposal("System.AssignedTo", "replace", "   ")).toEqual({ ok: true, value: "" });
  expect(checkFieldProposal("System.AssignedTo", "replace", "x".repeat(256)).ok).toBe(true);
  expect(checkFieldProposal("System.AssignedTo", "replace", "x".repeat(257)).ok).toBe(false);
  expect(checkFieldProposal("System.AssignedTo", "replace", "CONTOSO\\anna\n")).toEqual({ ok: true, value: "CONTOSO\\anna" });
  expect(checkFieldProposal("System.AssignedTo", "append", "anna").ok).toBe(false);
  expect(checkFieldProposal("System.AssignedTo", "add", "anna").ok).toBe(false);
  expect(fieldProposalValue("System.AssignedTo", "replace", "")).toBe("");
});

test("path (iteration/area): only replace, one line, 1–400 characters", () => {
  expect(checkFieldProposal("System.IterationPath", "replace", " Tailspin\\Sprint 6 ")).toEqual({
    ok: true,
    value: "Tailspin\\Sprint 6",
  });
  expect(checkFieldProposal("System.AreaPath", "replace", "Tailspin").ok).toBe(true);
  expect(checkFieldProposal("System.AreaPath", "append", "Tailspin").ok).toBe(false);
  expect(checkFieldProposal("System.IterationPath", "replace", "  ").ok).toBe(false);
  expect(checkFieldProposal("System.IterationPath", "replace", "x".repeat(400)).ok).toBe(true);
  expect(checkFieldProposal("System.IterationPath", "replace", "x".repeat(401)).ok).toBe(false);
  expect(fieldProposalValue("System.AreaPath", "add", "x")).toBeNull();
});
