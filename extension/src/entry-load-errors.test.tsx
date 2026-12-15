import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { screen } from "@testing-library/preact";
import { render } from "preact";

// The pages' loaders (the entry's index.tsx) must never spin forever: an error at
// startup (for example Extension Data that can't be read) is shown as text instead.

const READ_FAILED = "Couldn't read the settings: down";

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  // Unmount what the entry rendered, so no effect or observer of this test outlives it (and its SDK mock).
  const root = document.getElementById("root");
  if (root) render(null, root);
  vi.doUnmock("./sdk-init");
  vi.doUnmock("./host");
  vi.doUnmock("./host-templates");
  vi.doUnmock("./host-template-store");
  vi.doUnmock("azure-devops-extension-sdk");
});

function mockHostFailing() {
  vi.doMock("./sdk-init", () => ({ initSdk: async () => {} }));
  vi.doMock("./host", () => ({
    currentProjectId: () => "p1",
    currentProjectName: () => "Project 1",
    getToken: async () => "tok",
    getDataStore: async () => {
      throw new Error(READ_FAILED);
    },
  }));
  vi.doMock("./host-templates", () => ({ getTemplateStore: async () => ({ listOrgTemplates: async () => [], listProjectTemplates: async () => [] }) }));
  vi.doMock("./host-template-store", () => ({ getTemplateStore: async () => ({ listOrgTemplates: async () => [], listProjectTemplates: async () => [] }) }));
}

test("hub: a startup error is shown instead of an endless spinner", async () => {
  mockHostFailing();
  await import("./hub/index");
  expect((await screen.findByRole("alert")).textContent).toContain(READ_FAILED);
});

test("project settings: a read error is shown and no form (nothing to save over)", async () => {
  mockHostFailing();
  await import("./settings/index");
  expect((await screen.findByRole("alert")).textContent).toContain(READ_FAILED);
  expect(screen.queryByText("Save")).toBeNull();
});

test("collection settings: a read error is shown and no form (nothing to save over)", async () => {
  mockHostFailing();
  await import("./collection/index");
  expect((await screen.findByRole("alert")).textContent).toContain(READ_FAILED);
  expect(screen.queryByText("Save")).toBeNull();
});

test("Insights dialog: a startup error is shown and ADO is told the load failed", async () => {
  const notifyLoadFailed = vi.fn();
  vi.doMock("azure-devops-extension-sdk", () => ({
    notifyLoadFailed,
    notifyLoadSucceeded: vi.fn(),
    resize: vi.fn(), // DialogFrame asks the host for the dialog size
    getConfiguration: () => ({}),
  }));
  vi.doMock("./sdk-init", () => ({
    initSdk: async () => {
      throw new Error("the handshake failed");
    },
  }));
  await import("./insights/index");
  expect((await screen.findByRole("alert")).textContent).toContain("the handshake failed");
  expect(notifyLoadFailed).toHaveBeenCalled();
});

test("the sidebar: a configuration without a valid work item is shown as an error and ADO is told", async () => {
  const notifyLoadFailed = vi.fn();
  vi.doMock("azure-devops-extension-sdk", () => ({
    notifyLoadFailed,
    notifyLoadSucceeded: vi.fn(),
    resize: vi.fn(), // DialogFrame asks the host for the dialog size
    getConfiguration: () => ({ projectId: "p1", workItemId: "3" }),
  }));
  vi.doMock("./sdk-init", () => ({ initSdk: async () => {} }));
  vi.doMock("./host", () => ({ adoOrgBaseUrl: async () => undefined, getToken: async () => "tok", workItemUrl: () => "" }));
  await import("./insights/index");
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn't open Boardmate");
  expect(notifyLoadFailed).toHaveBeenCalled();
});

test("test questions dialog: a startup error is shown and ADO is told the load failed", async () => {
  const notifyLoadFailed = vi.fn();
  vi.doMock("azure-devops-extension-sdk", () => ({
    notifyLoadFailed,
    notifyLoadSucceeded: vi.fn(),
    resize: vi.fn(), // DialogFrame asks the host for the dialog size
    getConfiguration: () => ({}),
  }));
  vi.doMock("./sdk-init", () => ({
    initSdk: async () => {
      throw new Error("the handshake failed");
    },
  }));
  await import("./testquestions/index");
  expect((await screen.findByRole("alert")).textContent).toContain("the handshake failed");
  expect(notifyLoadFailed).toHaveBeenCalled();
});

test("test questions dialog shows the project's saved questions from localStorage", async () => {
  localStorage.setItem(
    "boardmate.testquestions.v1.p1",
    JSON.stringify({ v: 1, questions: [{ question: "Which areas are there?", expectTool: "list_areas", savedAt: 1 }] }),
  );
  vi.doMock("azure-devops-extension-sdk", () => ({
    notifyLoadFailed: vi.fn(),
    notifyLoadSucceeded: vi.fn(),
    resize: vi.fn(), // DialogFrame asks the host for the dialog size
    getConfiguration: () => ({ projectId: "p1" }),
  }));
  vi.doMock("./sdk-init", () => ({ initSdk: async () => {} }));
  await import("./testquestions/index");
  expect(await screen.findByDisplayValue("Which areas are there?")).toBeTruthy();
  localStorage.clear();
});

test("result dialog: a configuration of the wrong shape shows an error and tells the host the load failed", async () => {
  const notifyLoadFailed = vi.fn();
  vi.doMock("azure-devops-extension-sdk", () => ({
    notifyLoadFailed,
    notifyLoadSucceeded: vi.fn(),
    resize: vi.fn(),
    getConfiguration: () => ({ title: "T" }),
  }));
  vi.doMock("./sdk-init", () => ({ initSdk: async () => {} }));
  await import("./fieldresult/index");
  expect((await screen.findByRole("alert")).textContent).toContain("The suggestion couldn't be shown");
  expect(notifyLoadFailed).toHaveBeenCalled();
});

test("result dialog: the panel's suggestion shows next to the field's current value", async () => {
  vi.doMock("azure-devops-extension-sdk", () => ({
    notifyLoadFailed: vi.fn(),
    notifyLoadSucceeded: vi.fn(),
    resize: vi.fn(),
    getConfiguration: () => ({
      title: "Write acceptance criteria",
      fieldName: "Acceptance Criteria",
      current: "<p>Old</p>",
      proposal: "<p>New</p>",
      formatted: true,
      use: async () => null,
      undo: async () => null,
      dialog: { close: vi.fn() },
    }),
  }));
  vi.doMock("./sdk-init", () => ({ initSdk: async () => {} }));
  await import("./fieldresult/index");
  await screen.findByText("New");
  screen.getByText("Old");
});
