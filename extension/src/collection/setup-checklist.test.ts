import { test, expect } from "vitest";
import { setupSteps } from "./setup-checklist";

test("the steps: done states, the count and when the checklist shows", () => {
  const base = { ai: "missing", scope: false } as const;
  expect(setupSteps(base)).toEqual({ done: [false, false], count: 0, show: true });
  expect(setupSteps({ ...base, ai: "connected" })).toEqual({ done: [true, false], count: 1, show: true });
  expect(setupSteps({ ai: "connected", scope: true })).toEqual({ done: [true, true], count: 2, show: false });
  // Unknown (loading or a read error): no checklist rather than a wrong one.
  expect(setupSteps({ ...base, ai: "unknown" }).show).toBe(false);
});
