import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/preact";
import { render } from "preact";
import { OFF_TITLE } from "./i18n/en-project-off";

// The sidebar's loader reads whether Boardmate is on for the project before anything is analyzed, reads the work
// items (header and the current-project rule) and only then opens a tab.

beforeEach(() => {
  vi.resetModules();
  sessionStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  const root = document.getElementById("root");
  if (root) render(null, root);
  for (const m of ["azure-devops-extension-sdk", "./sdk-init", "./host", "./insights-local/host"]) vi.doUnmock(m);
  vi.unstubAllGlobals();
});

const adoItem = (id: number, project = "Shop") => ({
  id,
  fields: { "System.Title": `Item ${id}`, "System.WorkItemType": "User Story", "System.State": "New", "System.TeamProject": project },
  relations: [],
});

function mock(
  getValue: (key: string) => Promise<unknown>,
  config: Record<string, unknown> = { projectId: "p1", workItemId: 3, title: "T" },
  items: unknown[] | null = [adoItem(3)],
) {
  const analyze = vi.fn(async () => ({ rev: 1, score: 90, results: [], decisions: [], questions: [] }));
  const rules = vi.fn(async () => null);
  vi.doMock("azure-devops-extension-sdk", () => ({
    notifyLoadFailed: vi.fn(),
    notifyLoadSucceeded: vi.fn(),
    resize: vi.fn(),
    getConfiguration: () => config,
  }));
  vi.doMock("./sdk-init", () => ({ initSdk: async () => {} }));
  // The AI connection is ready: the gate gives the tab its calls at once.
  vi.doMock("./insights-local/host", () => ({
    LocalInsightsGate: ({ children }: { children: (calls: unknown) => unknown }) =>
      children({
        analyze,
        fetchRules: rules,
        stream: async function* () {
          return;
        },
      }),
  }));
  vi.doMock("./host", () => ({
    adoOrgBaseUrl: async () => "https://dev.azure.com/o",
    getDataStore: async () => ({ getValue, setValue: async () => {} }),
    getProjectSettingsUrl: (o: string | undefined) => (o ? `${o}/p1/_settings/x.settings-hub` : ""),
    getToken: async () => "tok",
    currentProjectName: () => "Shop",
    workItemUrl: () => "",
  }));
  const fetchMock = vi.fn(async () =>
    items ? new Response(JSON.stringify({ value: items }), { status: 200 }) : new Response("", { status: 500 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return { analyze, rules, fetchMock };
}

test("Insights panel, off: the notice with the settings link; nothing is analyzed", async () => {
  const { analyze, rules } = mock(async (key) => (key === "org" ? {} : { projectEnabled: false }));
  await import("./insights/index");
  await screen.findByText(OFF_TITLE);
  expect((screen.getByRole("link", { name: "Open project settings" }) as HTMLAnchorElement).href).toBe(
    "https://dev.azure.com/o/p1/_settings/x.settings-hub",
  );
  expect(analyze).not.toHaveBeenCalled();
  expect(rules).not.toHaveBeenCalled();
});

test("Insights panel, on: analyzes and shows no notice", async () => {
  const { analyze } = mock(async (key) => (key === "org" ? { activateEverywhere: true } : undefined));
  await import("./insights/index");
  await waitFor(() => expect(analyze).toHaveBeenCalled());
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
});

test("Insights panel, loading: nothing shows and nothing is analyzed before the settings are read", async () => {
  const { analyze } = mock(() => new Promise(() => {}));
  await import("./insights/index");
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
  expect(analyze).not.toHaveBeenCalled();
});

test("Insights panel, the settings can't be read: an error with Try again, nothing read or analyzed (fail closed, rule 18)", async () => {
  let broken = true;
  const { analyze, rules, fetchMock } = mock(async (key) => {
    if (broken) throw new Error("no access");
    return key === "org" ? { activateEverywhere: true } : undefined;
  });
  await import("./insights/index");
  expect((await screen.findByRole("alert")).textContent).toContain("no access");
  expect(screen.queryByText(OFF_TITLE)).toBeNull();
  expect(analyze).not.toHaveBeenCalled();
  expect(rules).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();

  broken = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(analyze).toHaveBeenCalled());
});

test("sidebar from the menu: a work item in another project → the message; nothing is analyzed or loaded", async () => {
  const { analyze, rules } = mock(
    async () => ({ activateEverywhere: true }),
    { projectId: "p1", workItemIds: [3, 4], tab: "insights", source: "query" },
    [adoItem(3), adoItem(4, "Other")],
  );
  await import("./insights/index");
  await screen.findByText("#4 is in another project. Boardmate works on work items in the current project — open it from its own project.");
  expect(screen.queryByRole("tab")).toBeNull();
  expect(analyze).not.toHaveBeenCalled();
  expect(rules).not.toHaveBeenCalled();
});

test("sidebar from the menu: Ask opens on Chat with the header from ADO; the analysis doesn't run", async () => {
  const { analyze, rules, fetchMock } = mock(async () => ({ activateEverywhere: true }), { projectId: "p1", workItemIds: [3], tab: "chat", source: "board" });
  await import("./insights/index");
  await screen.findByRole("heading", { name: "#3 Item 3" });
  expect(screen.getByRole("tab", { name: "Chat" }).getAttribute("aria-selected")).toBe("true");
  expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toContain("/_apis/wit/workitems?ids=3&$expand=relations");
  await new Promise((r) => setTimeout(r, 20));
  expect(analyze).not.toHaveBeenCalled();
  expect(rules).not.toHaveBeenCalled();
});

test("sidebar from the menu: the work items can't be read → an error, nothing loads", async () => {
  const { analyze } = mock(async () => ({ activateEverywhere: true }), { projectId: "p1", workItemIds: [3], tab: "insights", source: "board" }, null);
  await import("./insights/index");
  await screen.findByText(/Couldn't read the work item from Azure DevOps/);
  expect(analyze).not.toHaveBeenCalled();
});

test("several selected from the backlog: n work items on Chat; a chip opens one of them on Insights", async () => {
  const { analyze } = mock(async () => ({ activateEverywhere: true }), { projectId: "p1", workItemIds: [3, 4], tab: "chat", source: "backlog" }, [
    adoItem(3),
    adoItem(4),
  ]);
  await import("./insights/index");
  await screen.findByRole("heading", { name: "2 work items" });
  const { fireEvent } = await import("@testing-library/preact");
  fireEvent.click(screen.getByRole("button", { name: "Open #4 Item 4 on its own" }));
  await screen.findByRole("heading", { name: "#4 Item 4" });
  expect(screen.getByRole("tab", { name: "Insights" }).getAttribute("aria-selected")).toBe("true");
  await waitFor(() => expect(analyze).toHaveBeenCalledWith("p1", 4));
});
