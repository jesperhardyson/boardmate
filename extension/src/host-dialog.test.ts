import { test, expect, vi } from "vitest";

const openCustomDialog = vi.fn();
const openPanel = vi.fn();
vi.mock("azure-devops-extension-sdk", () => ({
  getService: async () => ({ openCustomDialog, openPanel }),
  getExtensionContext: () => ({ id: "pub.ext" }),
}));

test("openQuestionsDialog opens the test questions dialog with the project and onClose", async () => {
  const { openQuestionsDialog } = await import("./host");
  const onClose = vi.fn();
  await openQuestionsDialog("p1", onClose);
  expect(openCustomDialog).toHaveBeenCalledWith("pub.ext.questions-dialog", {
    title: "Test questions",
    configuration: { projectId: "p1" },
    lightDismiss: false,
    onClose,
  });
});

test("openInsightsPanel opens Insights as a large side panel titled Boardmate and with onClose", async () => {
  const { openInsightsPanel } = await import("./host");
  const onClose = vi.fn();
  await openInsightsPanel({ workItemId: 1 }, onClose);
  expect(openPanel).toHaveBeenLastCalledWith("pub.ext.insights-dialog", {
    title: "Boardmate",
    configuration: { workItemId: 1 },
    size: 2,
    lightDismiss: false,
    onClose,
  });
  expect(openCustomDialog).not.toHaveBeenCalledWith("pub.ext.insights-dialog", expect.anything());
});

test("openFieldResultDialog opens the result as a large side panel (ADO's dialogs have a fixed ~480 px width) with the template's title", async () => {
  const { openFieldResultDialog } = await import("./host");
  const onClose = vi.fn();
  await openFieldResultDialog("Write acceptance criteria", { proposal: "x" }, onClose);
  expect(openPanel).toHaveBeenLastCalledWith("pub.ext.field-result-dialog", {
    title: "Write acceptance criteria",
    configuration: { proposal: "x" },
    size: 2,
    lightDismiss: false,
    onClose,
  });
});

test("openTestStepsDialog opens the test steps as a large side panel", async () => {
  const { openTestStepsDialog } = await import("./host-panel");
  await openTestStepsDialog({ projectId: "p1", workItemId: 62 });
  expect(openPanel).toHaveBeenLastCalledWith("pub.ext.test-steps-dialog", {
    title: "Test steps",
    configuration: { projectId: "p1", workItemId: 62 },
    size: 2,
    lightDismiss: false,
  });
});

test("openSidebar (the menu) opens the same large side panel; without onClose none is passed", async () => {
  const { openSidebar } = await import("./host-panel");
  await openSidebar({ workItemIds: [51], tab: "chat" });
  expect(openPanel).toHaveBeenLastCalledWith("pub.ext.insights-dialog", {
    title: "Boardmate",
    configuration: { workItemIds: [51], tab: "chat" },
    size: 2,
    lightDismiss: false,
  });
});

