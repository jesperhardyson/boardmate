import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, waitFor, fireEvent } from "@testing-library/preact";
import { render } from "preact";
import { enPanel } from "../i18n/en-panel";

// The field panel's loader (workitem/index.tsx): which work item and project it runs for, and that a settings
// read error shows an error instead of running (rule 18).

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  const root = document.getElementById("root");
  if (root) render(null, root);
  vi.doUnmock("../sdk-init");
  vi.doUnmock("../host");
  vi.doUnmock("../host-templates");
  vi.doUnmock("../host-panel");
  vi.doUnmock("../api/child-type-pairs");
  vi.doUnmock("../insights-local/host");
  vi.doUnmock("azure-devops-extension-sdk");
  globalThis.__bmStrings = undefined;
  globalThis.__bmLang = undefined;
});

interface Setup {
  /** The form's System.TeamProject (the work item's project). */
  teamProject?: string;
  getValue?: (key: string) => Promise<unknown>;
}

function mockPanel({ teamProject = "Proj", getValue = async (key) => (key === "org" ? { activateEverywhere: true } : undefined) }: Setup) {
  const form = {
    getId: vi.fn(async () => 7),
    getFields: vi.fn(async () => [{ referenceName: "System.Title", name: "Title", type: 1 }]),
    getFieldValue: vi.fn(async (ref: string) => {
      if (ref === "System.TeamProject") return teamProject;
      if (ref === "System.WorkItemType") return "Bug";
      return "";
    }),
    setFieldValue: vi.fn(async () => true),
  };
  const dsGetValue = vi.fn(getValue);
  vi.doMock("azure-devops-extension-sdk", () => ({
    getContributionId: () => "pub.ext.panel",
    register: vi.fn(),
    getExtensionContext: () => ({ id: "pub.ext" }),
    resize: vi.fn(),
  }));
  vi.doMock("../sdk-init", () => ({ initSdk: async () => {} }));
  vi.doMock("../host", () => ({
    currentProjectId: () => "p1",
    currentProjectName: () => "Proj",
    getDataStore: async () => ({ getValue: dsGetValue, setValue: async () => {} }),
    getFormService: async () => form,
    fieldWriter: () => ({ setFieldValue: async () => {} }),
    readFieldValue: async () => "",
    adoOrgBaseUrlAtMount: async () => "https://dev.azure.com/o",
    manageTemplatesUrl: () => "https://dev.azure.com/o/manage",
    openFieldResultDialog: async () => {},
    openInsightsPanel: async () => {},
  }));
  vi.doMock("../host-templates", () => ({ getTemplateStore: async () => ({ listOrgTemplates: async () => [], listProjectTemplates: async () => [] }) }));
  vi.doMock("../host-panel", () => ({ openTestStepsDialog: async () => {} }));
  vi.doMock("../api/child-type-pairs", () => ({ loadChildTypePairs: async () => [] }));
  vi.doMock("../insights-local/host", () => ({ insightsRules: async () => null }));
  return { form, dsGetValue };
}

test("a work item of the page's project: the panel shows", async () => {
  mockPanel({});
  await import("./index");
  await screen.findByRole("button", { name: enPanel["panel.more"] });
  expect(screen.queryByText(enPanel["panel.otherProject"])).toBeNull();
});

test("an organization in Swedish: the first render is Swedish", async () => {
  mockPanel({ getValue: async (key) => (key === "org" ? { activateEverywhere: true, language: "sv" } : undefined) });
  await import("./index");
  await waitFor(() => expect(globalThis.__bmStrings?.panel).toBeDefined());
  const sv = globalThis.__bmStrings!;
  await screen.findByRole("button", { name: sv.panel!["panel.more"] });
  expect(screen.queryByRole("button", { name: enPanel["panel.more"] })).toBeNull();
  expect(globalThis.__bmLang).toBe("sv");
});

test("an organization in Swedish: the standard templates' names are Swedish too, even when the templates load first", async () => {
  // The settings read (and so the language) answers after the template reads.
  let release!: () => void;
  const late = new Promise<void>((r) => (release = r));
  mockPanel({
    getValue: async (key) => {
      if (key !== "org") return undefined;
      await late;
      return { activateEverywhere: true, language: "sv" };
    },
  });
  await import("./index");
  setTimeout(release, 20);
  await waitFor(() => expect(globalThis.__bmStrings?.["standard-templates"]).toBeDefined());
  const swedishTitle = globalThis.__bmStrings!["standard-templates"]!["STANDARD_NAMES.default-summary.title"]!;
  fireEvent.click(await screen.findByRole("button", { name: globalThis.__bmStrings!.panel!["panel.more"] }));
  await screen.findAllByText(swedishTitle);
  expect(screen.queryByText("Write summary")).toBeNull();
});

test("an organization in English loads no translation", async () => {
  mockPanel({});
  await import("./index");
  await screen.findByRole("button", { name: enPanel["panel.more"] });
  expect(globalThis.__bmLang).toBe("en");
  expect(globalThis.__bmStrings).toBeUndefined();
});

test("a work item from another project: a notice instead of the panel (the page's settings don't apply)", async () => {
  mockPanel({ teamProject: "Other" });
  await import("./index");
  await screen.findByText(enPanel["panel.otherProject"]);
  expect(screen.queryByRole("button", { name: enPanel["panel.more"] })).toBeNull();
});

test("the project's name differs only in case: the same project", async () => {
  mockPanel({ teamProject: "PROJ" });
  await import("./index");
  await screen.findByRole("button", { name: enPanel["panel.more"] });
});

test("settings that can't be read: the error is English, even in a Swedish browser (no language to know yet)", async () => {
  const lang = vi.spyOn(navigator, "language", "get").mockReturnValue("sv-SE");
  try {
    mockPanel({
      getValue: async (key) => {
        if (key === "org") throw new Error("down");
        return undefined;
      },
    });
    await import("./index");
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: enPanel["panel.retry"] })).toBeTruthy();
    expect(globalThis.__bmStrings).toBeUndefined();
  } finally {
    lang.mockRestore();
  }
});

test("on/off can't be read: an error with a retry, no panel (fail closed)", async () => {
  let fail = true;
  mockPanel({
    getValue: async (key) => {
      if (key === "org" && fail) throw new Error("Couldn't read the settings: down");
      return key === "org" ? { activateEverywhere: true } : undefined;
    },
  });
  await import("./index");
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn't read the settings: down");
  expect(screen.queryByRole("button", { name: enPanel["panel.more"] })).toBeNull();
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: enPanel["panel.retry"] }));
  await screen.findByRole("button", { name: enPanel["panel.more"] });
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
