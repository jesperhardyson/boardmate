import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { screen } from "@testing-library/preact";
import { render } from "preact";
import { enTestSteps } from "../i18n/en-teststeps";

// The test steps dialog tells the host itself whether it loaded: the handshake must say so (loaded: false),
// otherwise the host already counts it as loaded and notifyLoadFailed has no effect.

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  const root = document.getElementById("root");
  if (root) render(null, root);
  vi.doUnmock("azure-devops-extension-sdk");
  vi.doUnmock("../host");
  globalThis.__bmStrings = undefined;
  globalThis.__bmLang = undefined;
});

/** The dialog with no configuration (it shows ts.badConfig) and an organization document as given. */
function mockDialog(getDataStore: () => Promise<unknown>) {
  const init = vi.fn((_options?: { loaded?: boolean }) => {});
  const notifyLoadFailed = vi.fn();
  vi.doMock("azure-devops-extension-sdk", () => ({
    init,
    ready: async () => {},
    notifyLoadFailed,
    notifyLoadSucceeded: vi.fn(),
    resize: vi.fn(),
    getConfiguration: () => ({}),
  }));
  vi.doMock("../host", () => ({ adoOrgBaseUrlAtMount: async () => "https://dev.azure.com/o", getToken: async () => "tok", getDataStore }));
  return { init, notifyLoadFailed };
}

const orgDoc = (doc: unknown) => async () => ({ getValue: async (key: string) => (key === "org" ? doc : undefined), setValue: async () => {} });

test("the handshake leaves the load to the dialog, which reports a bad configuration as failed", async () => {
  const { init, notifyLoadFailed } = mockDialog(orgDoc(undefined));
  await import("./index");
  expect((await screen.findByRole("alert")).textContent).toContain(enTestSteps["ts.badConfig"]);
  expect(init).toHaveBeenCalledWith({ loaded: false });
  expect(notifyLoadFailed).toHaveBeenCalled();
  expect(globalThis.__bmStrings).toBeUndefined();
});

test("an organization in Swedish: the dialog's text is Swedish", async () => {
  mockDialog(orgDoc({ language: "sv" }));
  await import("./index");
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).not.toContain(enTestSteps["ts.badConfig"]);
  expect(alert.textContent).toContain("Teststegen");
});

test("an unreadable organization document: the dialog still opens, in English", async () => {
  mockDialog(async () => {
    throw new Error("offline");
  });
  await import("./index");
  expect((await screen.findByRole("alert")).textContent).toContain(enTestSteps["ts.badConfig"]);
});
