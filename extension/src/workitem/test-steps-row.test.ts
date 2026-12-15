import { test, expect, vi } from "vitest";
import { openStepsUnlessDirty, stepsRowMode } from "./test-steps-row";

test("the Steps row shows only when the form has the Steps field: Write without steps, Improve with steps", () => {
  expect(stepsRowMode(["System.Title"], undefined)).toBeNull();
  expect(stepsRowMode(["System.Title", "Microsoft.VSTS.TCM.Steps"], undefined)).toBe("write");
  expect(stepsRowMode(["Microsoft.VSTS.TCM.Steps"], "")).toBe("write");
  expect(stepsRowMode(["Microsoft.VSTS.TCM.Steps"], '<steps id="0" last="0"/>')).toBe("write");
  expect(stepsRowMode(["Microsoft.VSTS.TCM.Steps"], '<steps id="0" last="1"><step id="1" type="ActionStep"></step></steps>')).toBe("improve");
  expect(stepsRowMode(["Microsoft.VSTS.TCM.Steps"], '<steps id="0" last="2"><compref id="2" ref="61" /></steps>')).toBe("improve");
});

test("a dirty form opens nothing; a saved one opens the dialog", async () => {
  const open = vi.fn(async () => {});
  expect(await openStepsUnlessDirty({ isDirty: async () => true }, open)).toBe("dirty");
  expect(open).not.toHaveBeenCalled();
  expect(await openStepsUnlessDirty({ isDirty: async () => false }, open)).toBe("opened");
  expect(open).toHaveBeenCalledTimes(1);
});
