import { test, expect } from "vitest";
import { checkPersistedPlanState, planTrace } from "./plan-state";

test("checkPersistedPlanState accepts a valid state and drops a wrong shape", () => {
  const ok = { selected: ["0", "1:4"], outcomes: [["0", { status: "done", createdId: 3 }]], phase: "running" };
  expect(checkPersistedPlanState(ok)).toEqual(ok);
  expect(checkPersistedPlanState({ ...ok, outcomes: [["0", { status: "hacked" }]] })).toBeNull();
  expect(checkPersistedPlanState({ ...ok, selected: ["<script>"] })).toBeNull();
  expect(checkPersistedPlanState({ ...ok, outcomes: [["0", { status: "done", createdId: -1 }]] })).toBeNull();
  expect(checkPersistedPlanState({ ...ok, phase: "runs" })).toBeNull();
});

test("planTrace counts the outcomes and lists new IDs", () => {
  expect(
    planTrace("chat.tracePlan", [
      ["0", { status: "done", createdId: 5 }],
      ["1", { status: "failed", error: "x" }],
      ["2", { status: "maybe-created" }],
      ["3", { status: "skipped" }],
    ]),
  ).toBe("The plan ran: 1 done, 2 failed, 1 skipped. Created #5.");
  expect(planTrace("chat.tracePlanInterrupted", [])).toBe("The plan was interrupted when the page reloaded: 0 done, 0 failed, 0 skipped.");
});
