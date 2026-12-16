import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor } from "@testing-library/preact";
import { render } from "preact";
import { OFF_TITLE } from "./i18n/en-project-off";

// The hub's loader reads whether Boardmate is on for the project before the chat shows.

beforeEach(() => {
  vi.resetModules();
  sessionStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  const root = document.getElementById("root");
  if (root) render(null, root);
  vi.doUnmock("./sdk-init");
  vi.doUnmock("./host");
  vi.doUnmock("./host-template-store");
  vi.doUnmock("./host-session");
  vi.doUnmock("./hub/local-chat-entry");
});

function mockHost(getValue: (key: string) => Promise<unknown>) {
  vi.doMock("./sdk-init", () => ({ initSdk: async () => {} }));
  vi.doMock("./host", () => ({
    currentProjectId: () => "p1",
    currentProjectName: () => "Proj",
    currentUserName: () => "Ann",
    extensionVersion: () => "1.0.0",
    getToken: async () => "tok",
    pageAdoUrls: async () => null,
    getDataStore: async () => ({ getValue, setValue: async () => {} }),
    adoOrgBaseUrl: async () => "https://dev.azure.com/o",
    adoOrgBaseUrlAtMount: async () => "https://dev.azure.com/o",
    getProjectSettingsUrl: (o: string | undefined) => (o ? `${o}/p1/_settings/x.settings-hub` : ""),
    getHostQueryParam: async () => undefined,
    workItemUrl: () => "",
    pathUrl: () => undefined,
    openQuestionsDialog: async () => {},
  }));
  vi.doMock("./host-session", () => ({ currentOrg: () => ({ id: "o", name: "o" }), currentUser: () => ({ id: "u" }) }));
  // The AI connection is ready: the gate gives the chat its run at once.
  vi.doMock("./hub/local-chat-entry", () => ({
    LocalChatEntry: ({ children }: { children: (run: unknown) => unknown }) =>
      children(async function* () {
        yield { type: "done" };
      }),
  }));
  vi.doMock("./host-template-store", () => ({ getTemplateStore: async () => ({ listOrgTemplates: async () => [], listProjectTemplates: async () => [] }) }));
}

const box = () => document.querySelector(".chat-input-row textarea") as HTMLTextAreaElement | null;

test("hub, off: the notice with the settings link, the input disabled", async () => {
  mockHost(async (key) => (key === "org" ? { activateEverywhere: false } : { projectEnabled: false }));
  await import("./hub/index");
  await screen.findByText(OFF_TITLE);
  expect((screen.getByRole("link", { name: "Open project settings" }) as HTMLAnchorElement).href).toBe(
    "https://dev.azure.com/o/p1/_settings/x.settings-hub",
  );
  expect(box()?.disabled).toBe(true);
});

test("hub, on: no notice, the input works", async () => {
  mockHost(async (key) => (key === "org" ? { enabledProjects: ["p1"] } : undefined));
  await import("./hub/index");
  await waitFor(() => expect(box()).not.toBeNull());
  expect(box()?.disabled).toBe(false);
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
});

test("hub, loading: neither the notice nor the input before the settings are read", async () => {
  mockHost(() => new Promise(() => {}));
  await import("./hub/index");
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
  expect(box()).toBeNull();
});

test("hub, the settings can't be read: an error and no chat (fail closed, rule 18)", async () => {
  mockHost(async (key) => {
    if (key === "org") throw new Error("Couldn't read the settings: no access");
    return undefined;
  });
  await import("./hub/index");
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn't read the settings: no access");
  expect(box()).toBeNull();
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
});
