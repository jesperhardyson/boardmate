import { test, expect, vi } from "vitest";
import { parseTestStepsConfig } from "./config";

test("the configuration is validated before anything is read", () => {
  const close = vi.fn();
  const dialog = { close };
  const cfg = parseTestStepsConfig({ projectId: "p1", workItemId: 62, fromForm: true, dialog });
  expect(cfg).toMatchObject({ projectId: "p1", workItemId: 62, fromForm: true });
  cfg!.close!("written");
  expect(close).toHaveBeenCalledWith("written");
  expect(parseTestStepsConfig({ projectId: "p1", workItemId: 62, fromForm: "yes" })).toEqual({ projectId: "p1", workItemId: 62 });
  for (const bad of [null, "x", {}, { projectId: "", workItemId: 1 }, { projectId: "p", workItemId: 0 }, { projectId: "p", workItemId: "62" }]) {
    expect(parseTestStepsConfig(bad)).toBeNull();
  }
});

test("unsaved is passed through only as true", () => {
  expect(parseTestStepsConfig({ projectId: "p1", workItemId: 62, unsaved: true })).toEqual({ projectId: "p1", workItemId: 62, unsaved: true });
  expect(parseTestStepsConfig({ projectId: "p1", workItemId: 62, unsaved: "yes" })).toEqual({ projectId: "p1", workItemId: 62 });
});

test("in a side panel the host passes panel.close (a dialog: dialog.close)", () => {
  const close = vi.fn();
  parseTestStepsConfig({ projectId: "p1", workItemId: 62, panel: { close } })!.close!("written");
  expect(close).toHaveBeenCalledWith("written");
});
