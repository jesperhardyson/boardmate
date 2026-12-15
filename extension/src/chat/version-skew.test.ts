import { test, expect } from "vitest";
import type { SseChunk } from "@boardmate/shared";
import { featureForField } from "../workitem/apply";

// Version skew: an OLDER hub (before the tag, state, priority and person kinds) against the chunks the
// engine sends today. The validators below are copies of ChatPanel.tsx as they looked then (replaceProposal,
// appendProposal and the chunk branch). featureForField is unchanged and shared.

function oldReplaceProposal(p: unknown) {
  if (typeof p !== "object" || p === null) return null;
  const o = p as Record<string, unknown>;
  if (typeof o.workItemId !== "number" || typeof o.field !== "string" || typeof o.newValue !== "string") return null;
  if (o.mode !== undefined && o.mode !== "replace") return null;
  return { workItemId: o.workItemId, field: o.field, newValue: o.newValue };
}

function oldAppendProposal(p: unknown) {
  if (typeof p !== "object" || p === null) return null;
  const o = p as Record<string, unknown>;
  if (typeof o.workItemId !== "number" || typeof o.field !== "string" || typeof o.addition !== "string") return null;
  return { workItemId: o.workItemId, field: o.field, newValue: o.addition, mode: "append" };
}

/** The old client's decision: does the chunk become an approvable card? */
function oldClientShowsCard(chunk: SseChunk): boolean {
  if (chunk.type !== "proposal" && chunk.type !== "field-append") return false; // unknown chunk type is ignored
  const p = chunk.type === "proposal" ? oldReplaceProposal(chunk.proposal) : oldAppendProposal(chunk.proposal);
  return p !== null && featureForField(p.field) !== null;
}

// The shapes the engine sends today.
const NEW_CHUNKS: SseChunk[] = [
  { type: "proposal", proposal: { workItemId: 2, field: "System.Title", newValue: "New title" } },
  { type: "field-append", proposal: { workItemId: 2, field: "System.Title", addition: "123" } },
  { type: "field-tags", proposal: { workItemId: 2, tag: "Frontend", op: "add" } },
  { type: "field-tags", proposal: { workItemId: 2, tag: "Frontend", op: "remove" } },
  { type: "proposal", proposal: { workItemId: 2, field: "System.State", newValue: "Active", allowed: ["New", "Active"] } },
  { type: "proposal", proposal: { workItemId: 2, field: "Microsoft.VSTS.Common.Priority", newValue: "2" } },
  // Assigned to (with a person and a removed assignment).
  { type: "proposal", proposal: { workItemId: 2, field: "System.AssignedTo", newValue: "anna@contoso.com", displayName: "Anna" } },
  { type: "proposal", proposal: { workItemId: 2, field: "System.AssignedTo", newValue: "" } },
  // Iteration/area as field suggestions, moving several and links.
  { type: "proposal", proposal: { workItemId: 2, field: "System.IterationPath", newValue: "P\\Sprint 6" } },
  { type: "proposal", proposal: { workItemId: 2, field: "System.AreaPath", newValue: "P\\Web" } },
  {
    type: "move-proposal",
    moveProposal: { field: "System.AreaPath", value: "P\\Web", items: [{ id: 2, title: "T", type: "Task", current: "P" }] },
  },
  { type: "link-proposal", linkProposal: { sourceId: 2, targetId: 7, type: "child", action: "add" } },
];

test.each(NEW_CHUNKS.map((c) => [c.type, c] as const))(
  "old client: new field suggestions (%s) are dropped — never a card that writes wrong",
  (_n, chunk) => {
    expect(oldClientShowsCard(chunk)).toBe(false);
  },
);

test("old client: the existing fields work as before", () => {
  expect(
    oldClientShowsCard({ type: "proposal", proposal: { workItemId: 2, field: "System.Description", newValue: "x" } }),
  ).toBe(true);
  expect(
    oldClientShowsCard({ type: "field-append", proposal: { workItemId: 2, field: "System.Description", addition: "x" } }),
  ).toBe(true);
});

test("featureForField stays limited to the HTML fields (the form features aren't touched)", () => {
  for (const f of [
    "System.Title",
    "System.Tags",
    "System.State",
    "Microsoft.VSTS.Common.Priority",
    "System.AssignedTo",
    "System.IterationPath",
    "System.AreaPath",
  ]) {
    expect(featureForField(f)).toBeNull();
  }
});

// A hub from before path suggestions (knows the field kinds but not "path"):
// iteration/area isn't approvable, and the new chunk types are ignored.
test("an older hub: path suggestions and move/link proposals never become a card", () => {
  const KINDS_BEFORE_T7 = new Set([
    "System.Description",
    "Microsoft.VSTS.Common.AcceptanceCriteria",
    "Microsoft.VSTS.TCM.ReproSteps",
    "System.Title",
    "System.Tags",
    "System.State",
    "Microsoft.VSTS.Common.Priority",
    "System.AssignedTo",
  ]);
  const KNOWN_TYPES_BEFORE_T7 = new Set(["proposal", "field-append", "field-tags", "create-proposal"]);
  const showsCard = (c: SseChunk) =>
    KNOWN_TYPES_BEFORE_T7.has(c.type) &&
    c.type !== "create-proposal" &&
    KINDS_BEFORE_T7.has(String((c.proposal as { field?: unknown } | undefined)?.field ?? "System.Tags"));
  for (const c of NEW_CHUNKS.slice(-4)) expect(showsCard(c), c.type).toBe(false);
});
