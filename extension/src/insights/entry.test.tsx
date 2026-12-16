import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/preact";
import { render } from "preact";

// The sidebar's startup: it tells the host itself whether it loaded (the handshake says loaded: false), and when the
// project's settings can't be read it shows an error with Try again and analyzes or sends nothing (rule 18).

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  const root = document.getElementById("root");
  if (root) render(null, root);
  vi.doUnmock("azure-devops-extension-sdk");
  vi.doUnmock("../host");
  vi.doUnmock("./lazy-tab");
  vi.unstubAllGlobals();
});

function mockSdk(config: unknown) {
  const sdk = { init: vi.fn((_options?: { loaded?: boolean }) => {}), notifyLoadFailed: vi.fn(), notifyLoadSucceeded: vi.fn() };
  vi.doMock("azure-devops-extension-sdk", () => ({ ...sdk, ready: async () => {}, resize: vi.fn(), getConfiguration: () => config }));
  return sdk;
}

function mockHost(getValue: (key: string) => Promise<unknown>) {
  const getToken = vi.fn(async () => "tok");
  vi.doMock("../host", () => ({
    adoOrgBaseUrl: async () => undefined,
    currentProjectName: () => "Project",
    getDataStore: async () => ({ getValue, setValue: async () => {} }),
    getToken,
    workItemUrl: () => "",
  }));
  // The tabs' content is not under test: nothing in it may start.
  vi.doMock("./lazy-tab", () => ({ lazyTab: () => () => <p>tab</p> }));
  return { getToken };
}

test("a bad configuration is reported to the host as a failed load", async () => {
  const sdk = mockSdk({});
  mockHost(async () => undefined);
  await import("./index");
  await screen.findByRole("alert");
  expect(sdk.init).toHaveBeenCalledWith({ loaded: false });
  expect(sdk.notifyLoadFailed).toHaveBeenCalled();
  expect(sdk.notifyLoadSucceeded).not.toHaveBeenCalled();
});

test("settings that can't be read: an error with Try again and nothing read or sent; Try again loads the panel", async () => {
  const sdk = mockSdk({ projectId: "p1", workItemId: 3, title: "Filter the list" });
  let broken = true;
  const { getToken } = mockHost(async () => {
    if (broken) throw new Error("Couldn't read the settings: no access");
    return { activateEverywhere: true };
  });
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  await import("./index");
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Couldn't read the settings: no access");
  expect(screen.queryByText("tab")).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(getToken).not.toHaveBeenCalled();
  expect(sdk.notifyLoadFailed).not.toHaveBeenCalled();

  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.queryByText("Couldn't read the settings: no access")).toBeNull());
  await waitFor(() => expect(document.body.textContent).toContain("Filter the list"));
});
