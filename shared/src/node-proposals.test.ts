import { test, expect } from "vitest";
import { checkNodeProposal, nodePath } from "./node-proposals";

const ok = (x: unknown) => {
  const r = checkNodeProposal(x);
  if (!r.ok) throw new Error(r.message);
  return r.proposal;
};
const fails = (x: unknown) => {
  const r = checkNodeProposal(x);
  expect(r.ok).toBe(false);
  return r.ok ? "" : r.message;
};

test("a valid iteration is normalized (trim, only known fields)", () => {
  expect(
    ok({ kind: "iteration", parentPath: " Proj\\Release 1 ", name: "  Sprint 7 ", startDate: "2026-11-02", finishDate: "2026-11-13", addToTeam: true, extra: 1 }),
  ).toEqual({ kind: "iteration", parentPath: "Proj\\Release 1", name: "Sprint 7", startDate: "2026-11-02", finishDate: "2026-11-13", addToTeam: true });
  expect(ok({ kind: "area", parentPath: "Proj", name: "Team Blue" })).toEqual({ kind: "area", parentPath: "Proj", name: "Team Blue" });
});

test("forbidden characters in the name give an error", () => {
  for (const c of ["\\", "/", ":", "*", "?", '"', "<", ">", "|", "#", "$", "&", "%", "+"]) {
    expect(fails({ kind: "area", parentPath: "Proj", name: `Team${c}A` }), c).toMatch(/cannot contain/);
  }
  expect(fails({ kind: "area", parentPath: "Proj", name: "Team\u0007A" })).toMatch(/cannot contain/);
  expect(fails({ kind: "area", parentPath: "Proj", name: "Team\nA" })).toMatch(/cannot contain/);
});

test("the name . or .. gives an error, as do empty and too long", () => {
  expect(fails({ kind: "iteration", parentPath: "Proj", name: ".." })).toMatch(/\.\./);
  expect(fails({ kind: "iteration", parentPath: "Proj", name: " . " })).toMatch(/\./);
  expect(fails({ kind: "iteration", parentPath: "Proj", name: "   " })).toMatch(/name is required/);
  expect(ok({ kind: "iteration", parentPath: "Proj", name: "x".repeat(255) }).name).toHaveLength(255);
  expect(fails({ kind: "iteration", parentPath: "Proj", name: "x".repeat(256) })).toMatch(/255/);
});

test("end date before start date gives an error", () => {
  expect(fails({ kind: "iteration", parentPath: "Proj", name: "S", startDate: "2026-11-13", finishDate: "2026-11-02" })).toMatch(/end date/i);
  // The same day is fine.
  expect(ok({ kind: "iteration", parentPath: "Proj", name: "S", startDate: "2026-11-02", finishDate: "2026-11-02" }).finishDate).toBe("2026-11-02");
});

test("dates on an area give an error", () => {
  expect(fails({ kind: "area", parentPath: "Proj", name: "A", startDate: "2026-11-02", finishDate: "2026-11-13" })).toMatch(/only to iterations/);
  expect(fails({ kind: "area", parentPath: "Proj", name: "A", addToTeam: true })).toMatch(/only to iterations/);
});

test("dates must be valid YYYY-MM-DD and given both or neither", () => {
  expect(fails({ kind: "iteration", parentPath: "Proj", name: "S", startDate: "2026-02-30", finishDate: "2026-03-01" })).toMatch(/YYYY-MM-DD/);
  expect(fails({ kind: "iteration", parentPath: "Proj", name: "S", startDate: "2/11/2026", finishDate: "2026-03-01" })).toMatch(/YYYY-MM-DD/);
  expect(fails({ kind: "iteration", parentPath: "Proj", name: "S", startDate: "2026-11-02" })).toMatch(/both/);
  // Empty dates count as none.
  expect(ok({ kind: "iteration", parentPath: "Proj", name: "S", startDate: "", finishDate: "" })).toEqual({ kind: "iteration", parentPath: "Proj", name: "S" });
});

test("unknown kind, missing parent and wrong types give an error", () => {
  expect(fails(null)).toBeTruthy();
  expect(fails({ kind: "team", parentPath: "Proj", name: "S" })).toMatch(/kind/);
  expect(fails({ kind: "area", parentPath: " ", name: "S" })).toMatch(/parent/);
  expect(fails({ kind: "area", parentPath: "Proj", name: 5 })).toMatch(/name is required/);
  expect(fails({ kind: "iteration", parentPath: "Proj", name: "S", addToTeam: "yes" })).toMatch(/addToTeam/);
  expect(fails({ kind: "area", parentPath: "x".repeat(400), name: "S" })).toMatch(/too long/);
});

test("nodePath gives parent\\name", () => {
  expect(nodePath({ parentPath: "Proj\\Web", name: "Team A" })).toBe("Proj\\Web\\Team A");
});

test("the parent path has no empty, . or .. segments (they would move the write elsewhere in the tree)", () => {
  for (const parentPath of ["Proj\\..\\Other", "Proj\\.", "..", "Proj\\\\Sprints", "Proj\\ .. ", "\\Proj", "Proj\\"]) {
    expect(fails({ kind: "iteration", parentPath, name: "Sprint 1" }), parentPath).toMatch(/parent/);
  }
  expect(ok({ kind: "iteration", parentPath: "Proj\\Release 1\\.hidden", name: "Sprint 1" }).parentPath).toBe("Proj\\Release 1\\.hidden");
});
