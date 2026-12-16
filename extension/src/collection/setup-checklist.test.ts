import { test, expect } from "vitest";
import { setupSteps } from "./setup-checklist";

test("the steps: done states, the count and when the checklist shows", () => {
  const base = { ai: "missing", scope: false, environment: false } as const;
  expect(setupSteps(base)).toEqual({ done: [false, false, false], count: 0, show: true });
  expect(setupSteps({ ...base, ai: "connected" })).toEqual({ done: [true, false, false], count: 1, show: true });
  // Unknown (loading or a read error): no checklist rather than a wrong one.
  expect(setupSteps({ ...base, ai: "unknown" }).show).toBe(false);
});

test("step 3 is the environment check: done only when the report is loaded and all ok; it never keeps the checklist open", () => {
  // Steps 1 and 2 done: the checklist hides whatever step 3 shows.
  expect(setupSteps({ ai: "connected", scope: true, environment: false }).show).toBe(false);
  expect(setupSteps({ ai: "connected", scope: true, environment: true })).toEqual({ done: [true, true, true], count: 3, show: false });
  expect(setupSteps({ ai: "connected", scope: false, environment: true })).toEqual({ done: [true, false, true], count: 2, show: true });
  // Not loaded yet: not done.
  expect(setupSteps({ ai: "connected", scope: false, environment: "unknown" }).done[2]).toBe(false);
});
