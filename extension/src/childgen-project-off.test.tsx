import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/preact";
import { render } from "preact";
import { OFF_TITLE } from "./i18n/en-project-off";
import { PROJECT_NOT_ENABLED } from "./api/project-off";

// The child generator's loader reads whether Boardmate is on for the project before the tab shows.

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  const root = document.getElementById("root");
  if (root) render(null, root);
  vi.doUnmock("./sdk-init");
  vi.doUnmock("./host");
  vi.doUnmock("./workitem/form-events");
  vi.doUnmock("./api/child-type-pairs");
  vi.doUnmock("./breakdown-local/host");
});

const PAIRS = { discovered: [], enabled: [{ parentType: "User Story", childType: "Task", relation: "parent-child" }] };

const useFormSession = vi.fn((_id: number | null, _loadedRevision?: number) => ({ revision: 0, stale: false }));

function mock(getValue: (key: string) => Promise<unknown>, fetchPairs = vi.fn(async () => PAIRS)) {
  useFormSession.mockClear();
  vi.doMock("./sdk-init", () => ({ initSdk: async () => {} }));
  vi.doMock("./workitem/form-events", () => ({
    formEvents: { ensureRegistered: () => {}, useFormSession },
  }));
  vi.doMock("./api/child-type-pairs", () => ({ loadChildTypePairs: fetchPairs }));
  // The AI connection is ready: the gate gives the generator its calls at once.
  vi.doMock("./breakdown-local/host", () => ({
    LocalBreakdownGate: ({ children }: { children: (calls: unknown) => unknown }) => children({ generate: vi.fn(), create: vi.fn() }),
  }));
  vi.doMock("./host", () => ({
    currentProjectId: () => "p1",
    getToken: async () => "tok",
    getDataStore: async () => ({ getValue, setValue: async () => {} }),
    adoOrgBaseUrl: async () => "https://dev.azure.com/o",
    getProjectSettingsUrl: (o: string | undefined) => (o ? `${o}/p1/_settings/x.settings-hub` : ""),
    workItemUrl: () => "",
    getFormService: async () => ({ getId: async () => 7, getFieldValue: async () => "User Story" }),
  }));
  return fetchPairs;
}

const generate = () => screen.queryByRole("button", { name: /Generate/ }) as HTMLButtonElement | null;

test("child generator, off: the notice and Generate greyed out; the type pairs aren't fetched", async () => {
  const fetchPairs = mock(async (key) => (key === "org" ? {} : { projectEnabled: false }));
  await import("./childgen/index");
  await screen.findByText(OFF_TITLE);
  expect((screen.getByRole("link", { name: "Open project settings" }) as HTMLAnchorElement).href).toBe(
    "https://dev.azure.com/o/p1/_settings/x.settings-hub",
  );
  expect(generate()?.disabled).toBe(true);
  expect(fetchPairs).not.toHaveBeenCalled();
});

test("child generator, on: no notice and Generate enabled", async () => {
  mock(async (key) => (key === "org" ? { activateEverywhere: true } : undefined));
  await import("./childgen/index");
  await waitFor(() => expect(generate()).not.toBeNull());
  expect(generate()?.disabled).toBe(false);
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
});

test("child generator, loading: the spinner, neither the notice nor Generate", async () => {
  mock(() => new Promise(() => {}));
  await import("./childgen/index");
  await screen.findByRole("status", { name: "Loading" });
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
  expect(generate()).toBeNull();
});

test("child generator, the settings can't be read: an error with Try again, nothing fetched or generated (rule 18)", async () => {
  let broken = true;
  const fetchPairs = mock(async (key) => {
    if (broken) throw new Error("no access");
    return key === "org" ? { activateEverywhere: true } : undefined;
  });
  await import("./childgen/index");
  expect((await screen.findByRole("alert")).textContent).toContain("no access");
  expect(generate()).toBeNull();
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
  expect(fetchPairs).not.toHaveBeenCalled();

  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(generate()).not.toBeNull());
  expect(generate()?.disabled).toBe(false);
});

test("child generator: the form session gets the revision the shown work item was read for (A → B → A)", async () => {
  mock(async (key) => (key === "org" ? { activateEverywhere: true } : undefined));
  await import("./childgen/index");
  await waitFor(() => expect(generate()).not.toBeNull());
  expect(useFormSession).toHaveBeenLastCalledWith(7, 0);
  expect(useFormSession.mock.calls[0]).toEqual([null, -1]);
});

test("child generator, the type pairs come back as not enabled: the notice instead of an error", async () => {
  mock(
    async (key) => (key === "org" ? { activateEverywhere: true } : undefined),
    vi.fn(async () => {
      throw new Error(PROJECT_NOT_ENABLED);
    }),
  );
  await import("./childgen/index");
  await screen.findByText(OFF_TITLE);
  expect(screen.queryByText(PROJECT_NOT_ENABLED)).toBeNull();
});
