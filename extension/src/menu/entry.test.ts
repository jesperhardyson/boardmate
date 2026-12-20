import { afterEach, expect, test, vi } from "vitest";

// The hidden menu page loads with every Boards page: it reads the organization's language only when the test steps
// action runs (the panel's title is in it), never at load.

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("azure-devops-extension-sdk");
  vi.doUnmock("../host-panel");
  vi.doUnmock("../i18n/language");
});

test("the menu page reads the organization's language only when test steps opens", async () => {
  const handlers = new Map<string, () => { execute: (context: unknown) => void }>();
  const init = vi.fn();
  vi.doMock("azure-devops-extension-sdk", () => ({
    init,
    ready: async () => {},
    register: (id: string, f: () => { execute: (context: unknown) => void }) => handlers.set(id, f),
    getWebContext: () => ({ project: { id: "p1" } }),
  }));
  const openTestStepsDialog = vi.fn(async () => {});
  vi.doMock("../host-panel", () => ({ openSidebar: vi.fn(async () => {}), openTestStepsDialog }));
  const applyOrgLanguage = vi.fn(async () => {});
  vi.doMock("../i18n/language", () => ({ applyOrgLanguage }));

  await import("./index");
  await new Promise((r) => setTimeout(r, 0));
  expect(init).toHaveBeenCalledTimes(1);
  expect(applyOrgLanguage).not.toHaveBeenCalled();

  handlers.get("boardmate-test-steps")!().execute({ workItemId: 5, workItemTypeName: "Test Case" });
  await vi.waitFor(() => expect(openTestStepsDialog).toHaveBeenCalled());
  expect(applyOrgLanguage).toHaveBeenCalledTimes(1);
});
