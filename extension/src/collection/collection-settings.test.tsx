import { test, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import { CollectionSettings, orgPanelFromTab, type AiSetup, type CollectionSettingsProps } from "./collection-settings";
import { buildOverview, type OrgScope } from "./org-overview";
import type { AdoProject } from "../api/projects-client";
import type { ConnectionStore } from "../ai-connection/connection";
import type { EnvironmentReport } from "./environment-check";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const projects: AdoProject[] = [
  { id: "id-a", name: "Project A" },
  { id: "id-b", name: "Project B" },
];
const overview = buildOverview(projects, [{ id: "project:id-b", projectEnabled: true }, { id: "hidden-org-templates:id-a", hiddenIds: ["o1"] }], []);
const noneOn = buildOverview(projects, [], []);

const SHARED: AiSetup = { shared: { provider: "openai", model: "gpt-5-mini", hasKey: true, baseUrl: "https://api.openai.com/v1" }, personal: false };
const NONE: AiSetup = { shared: null, personal: false };

/** Extension Data in memory: what the connection panel reads and writes. */
function memoryStore(): ConnectionStore {
  let personal: unknown = null;
  let shared: unknown = null;
  return {
    readPersonal: async () => personal,
    writePersonal: async (v) => void (personal = v),
    clearPersonal: async () => void (personal = null),
    readShared: async () => shared,
    writeShared: async (v) => void (shared = v),
    clearShared: async () => void (shared = null),
    readConfirmed: async () => null,
    confirm: async () => {},
  };
}

function props(over: Partial<CollectionSettingsProps> = {}): CollectionSettingsProps {
  return {
    savedScope: { mode: "off", projects: [] },
    onSaveScope: vi.fn(async () => {}),
    savedLanguage: "en",
    onSaveLanguage: vi.fn(async () => {}),
    availableProjects: projects,
    loadOverview: async () => overview,
    projectLink: (name) => `https://ado/${name}/_settings/x`,
    orgTemplates: [{ id: "o1", feature: "description", title: "Contoso: security requirements", description: "Permissions", system: "S" }],
    templateOps: { onCreate: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), loadFields: async () => [] },
    trialFor: vi.fn(),
    connectionStore: memoryStore(),
    loadAiSetup: async () => SHARED,
    environment: { kind: "services", name: "contoso" },
    // Pending by default: the checklist's step 3 stays not done.
    loadEnvironment: () => new Promise(() => {}),
    ...over,
  };
}

beforeEach(() => window.localStorage.clear());

const head = (name: RegExp) => screen.getByRole("button", { name });
const TONE_OF = (name: RegExp) => head(name).querySelector(".ps-pill")!.className;

test("one page without tabs: header with the Organization badge and five panels with summaries", async () => {
  render(<CollectionSettings {...props()} />);
  expect(screen.queryByRole("tab")).toBeNull();
  screen.getByRole("heading", { level: 1, name: /Boardmate\s*Organization/ });
  screen.getByText("Settings for the whole organization. Projects set up the rest themselves.");
  for (const p of [/^AI connection/, /^Which projects/, /^Project overview/, /^Organization prompt templates/, /^Language/]) {
    expect(head(p).getAttribute("aria-expanded")).toBe("false");
  }
  // Nothing about a plan or usage.
  expect(screen.queryByRole("button", { name: /^Plan & billing|^Usage/ })).toBeNull();
  await screen.findByText("Projects decide · 1 turned it on themselves");
  // "Projects decide" with a project that turned it on: the scope is in use (S2: On; the details in the summary).
  expect(within(head(/^Which projects/)).getByText("On").className).toContain("is-ok");
  screen.getByText("2 projects");
  screen.getByText("1 template · shown in all projects");
  await screen.findByText("Shared key · OpenAI · gpt-5-mini");
});

test("Which projects: Selected with search and summary lines; the save bar saves the scope and Undo resets", async () => {
  const onSaveScope = vi.fn(async (_s: OrgScope) => {});
  render(<CollectionSettings {...props({ onSaveScope })} />);
  fireEvent.click(head(/^Which projects/));
  const bar = document.querySelector(".ps-savebar") as HTMLElement;
  expect(bar.hidden).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: /Selected projects/ }));
  await waitFor(() => expect(document.getElementById("org-pp-id-b")?.textContent).toBe("Insights · Wiki"));
  expect(document.getElementById("org-pp-id-a")?.textContent).toBe("Off");
  fireEvent.click(screen.getByLabelText("Project A"));
  expect(document.getElementById("org-pp-id-a")?.textContent).toBe("Insights · Wiki");
  screen.getByText("Selected projects · 1 of 2 turned on by the organization");
  expect(bar.hidden).toBe(false);
  within(bar).getByText("1 unsaved change");
  fireEvent.click(within(bar).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(onSaveScope).toHaveBeenCalledWith({ mode: "selected", projects: ["id-a"] }));
  await within(bar).findByText("Saved ✓");

  fireEvent.click(screen.getByRole("radio", { name: /All projects/ }));
  screen.getByText("All projects in the organization");
  fireEvent.click(within(bar).getByRole("button", { name: "Undo" }));
  expect((screen.getByRole("radio", { name: /Selected projects/ }) as HTMLInputElement).checked).toBe(true);
});

test("a save error shows in the save bar and the change stays", async () => {
  render(<CollectionSettings {...props({ onSaveScope: async () => { throw new Error("conflict"); } })} />);
  fireEvent.click(head(/^Which projects/));
  fireEvent.click(screen.getByRole("radio", { name: /All projects/ }));
  fireEvent.click(within(screen.getByRole("region", { name: "Save" })).getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Not saved: Which projects (conflict).");
  screen.getByText("1 unsaved change");
});

test("Language: last on the page, the stored value, each language in its own name; the save bar saves it", async () => {
  const onSaveLanguage = vi.fn(async () => {});
  const onSaveScope = vi.fn(async () => {});
  render(<CollectionSettings {...props({ savedLanguage: "sv", onSaveLanguage, onSaveScope })} />);
  const heads = screen.getAllByRole("button", { name: /^(AI connection|Which projects|Project overview|Organization prompt templates|Language)/ });
  expect(heads.at(-1)!.textContent).toMatch(/^Language/);
  within(head(/^Language/)).getByText("Svenska");
  fireEvent.click(head(/^Language/));
  const select = screen.getByRole("combobox", { name: "Language for everyone in the organization" }) as HTMLSelectElement;
  expect(select.value).toBe("sv");
  expect([...select.options].map((o) => o.textContent)).toEqual(["English", "Svenska"]);
  screen.getByText(/Applies to everyone in the organization\. Reload the page to see the change\./);
  fireEvent.change(select, { target: { value: "en" } });
  const bar = document.querySelector(".ps-savebar") as HTMLElement;
  within(bar).getByText("1 unsaved change");
  fireEvent.click(within(bar).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(onSaveLanguage).toHaveBeenCalledWith("en"));
  await within(bar).findByText("Saved ✓");
  // Only what changed is written.
  expect(onSaveScope).not.toHaveBeenCalled();
});

test("Language: Undo resets it; a failed save names the part that failed and keeps it", async () => {
  render(<CollectionSettings {...props({ onSaveLanguage: async () => { throw new Error("conflict"); } })} />);
  fireEvent.click(head(/^Language/));
  const select = screen.getByRole("combobox", { name: /^Language for everyone/ }) as HTMLSelectElement;
  fireEvent.change(select, { target: { value: "sv" } });
  const bar = screen.getByRole("region", { name: "Save" });
  fireEvent.click(within(bar).getByRole("button", { name: "Undo" }));
  expect(select.value).toBe("en");
  fireEvent.change(select, { target: { value: "sv" } });
  fireEvent.click(head(/^Which projects/));
  fireEvent.click(screen.getByRole("radio", { name: /All projects/ }));
  fireEvent.click(within(bar).getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Not saved: Language (conflict). Everything else is saved.");
  screen.getByText("1 unsaved change");
  expect(select.value).toBe("sv");
});

test("the project overview loads lazily and follows the draft; the templates show 'hidden in N projects'", async () => {
  render(<CollectionSettings {...props()} />);
  fireEvent.click(head(/^Project overview/));
  const table = await screen.findByRole("table", { name: "Project overview" });
  within(table).getByRole("link", { name: /Project A/ });
  expect(within(table).getAllByText("Off")).toHaveLength(1);
  expect(within(table).getAllByRole("cell").filter((c) => c.textContent === "By the project")).toHaveLength(1);
  // The panel's summary line says what the table shows; the intro inside doesn't repeat it (U7).
  expect(screen.getAllByText(/What each project has turned on/)).toHaveLength(1);
  fireEvent.click(head(/^Organization prompt templates/));
  await screen.findByText("Permissions · hidden in projects: 1");
  expect(screen.queryByRole("button", { name: /^Project template/ })).toBeNull();
});

test("a read error for the overview is shown", async () => {
  render(<CollectionSettings {...props({ loadOverview: async () => { throw new Error("denied"); } })} />);
  await screen.findByText("Couldn't read the project settings");
  fireEvent.click(head(/^Project overview/));
  await screen.findByText("Couldn't read the project settings: denied");
});

test("Trial run only offers projects that are on according to the saved state", async () => {
  // Project B turned it on itself; A is off.
  const trialFor = vi.fn();
  render(<CollectionSettings {...props({ trialFor })} />);
  fireEvent.click(head(/^Organization prompt templates/));
  fireEvent.click(await screen.findByRole("button", { name: "New template" }));
  const search = await screen.findByRole("searchbox", { name: "Project to run in" });
  expect(search).toBeTruthy();
  screen.getByRole("button", { name: "Project B" });
  expect(screen.queryByRole("button", { name: "Project A" })).toBeNull();
});

test("Trial run: with All projects all are offered; Selected without projects is saved as Projects decide", async () => {
  const onSaveScope = vi.fn(async (_s: OrgScope) => {});
  render(<CollectionSettings {...props({ savedScope: { mode: "all", projects: [] }, onSaveScope })} />);
  fireEvent.click(head(/^Organization prompt templates/));
  fireEvent.click(await screen.findByRole("button", { name: "New template" }));
  await screen.findByRole("button", { name: "Project A" });
  screen.getByRole("button", { name: "Project B" });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(head(/^Which projects/));
  fireEvent.click(screen.getByRole("radio", { name: /Selected projects/ }));
  fireEvent.click(within(document.querySelector(".ps-savebar") as HTMLElement).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(onSaveScope).toHaveBeenCalledWith({ mode: "off", projects: [] }));
  await waitFor(() => expect((screen.getByRole("radio", { name: /Projects decide/ }) as HTMLInputElement).checked).toBe(true));
});

test("deep link ?tab= expands the right panel", () => {
  expect(orgPanelFromTab("templates")).toBe("templates");
  expect(orgPanelFromTab("overview")).toBe("overview");
  expect(orgPanelFromTab("unknown")).toBeUndefined();
  expect(orgPanelFromTab("constructor")).toBeUndefined();
  expect(orgPanelFromTab("ai")).toBe("ai");
  expect(orgPanelFromTab("AI-Provider")).toBe("ai");
  // The removed panels no longer have a deep link.
  expect(orgPanelFromTab("billing")).toBeUndefined();
  expect(orgPanelFromTab("usage")).toBeUndefined();
  render(<CollectionSettings {...props({ initialTab: "templates" })} />);
  expect(head(/^Organization prompt templates/).getAttribute("aria-expanded")).toBe("true");
});

// --- AI connection ---

test("a shared setting without a key isn't called a shared key, and your own server is named by its host", async () => {
  const own: AiSetup = { shared: { provider: "openai-compatible", model: "qwen", hasKey: false, baseUrl: "https://llm.contoso.local:8443/v1" }, personal: false };
  const r1 = render(<CollectionSettings {...props({ loadAiSetup: async () => own })} />);
  await screen.findByText("Shared setting · llm.contoso.local:8443 · qwen");
  expect(screen.queryByText(/Shared key/)).toBeNull();
  r1.unmount();
  render(<CollectionSettings {...props({ loadAiSetup: async () => ({ ...own, shared: { ...own.shared!, hasKey: true } }) })} />);
  await screen.findByText("Shared key · llm.contoso.local:8443 · qwen");
});

test("AI connection summaries: shared key, own keys only, not set up and a read error", async () => {
  const r1 = render(<CollectionSettings {...props()} />);
  await screen.findByText("Shared key · OpenAI · gpt-5-mini");
  expect(TONE_OF(/^AI connection/)).toContain("is-ok");
  r1.unmount();
  const r2 = render(<CollectionSettings {...props({ loadAiSetup: async () => ({ shared: null, personal: true }) })} />);
  await screen.findByText("No shared key · you use your own; others add theirs");
  r2.unmount();
  const r3 = render(<CollectionSettings {...props({ loadAiSetup: async () => NONE })} />);
  await screen.findByText("Not set up · share a key, or each person adds their own");
  expect(TONE_OF(/^AI connection/)).toContain("is-attention");
  r3.unmount();
  render(<CollectionSettings {...props({ loadAiSetup: async () => { throw new Error("denied"); } })} />);
  await screen.findByText("Couldn't read the AI connection");
});

test("?tab=ai expands the AI connection panel, which loads lazily and reads the store", async () => {
  const store = memoryStore();
  const readShared = vi.spyOn(store, "readShared");
  render(<CollectionSettings {...props({ initialTab: "ai", connectionStore: store })} />);
  expect(head(/^AI connection/).getAttribute("aria-expanded")).toBe("true");
  await waitFor(() => expect(readShared).toHaveBeenCalled());
});

test("the panel is lazy: the shell and the startup script only import the connection panel dynamically", () => {
  for (const file of ["collection-settings.tsx", "index.tsx"]) {
    const code = readFileSync(join(__dirname, file), "utf8");
    for (const m of code.matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gm)) {
      expect(m[1], `${file} imports ${m[1]} statically`).not.toMatch(/ConnectionPanel/);
    }
  }
  expect(readFileSync(join(__dirname, "collection-settings.tsx"), "utf8")).toContain('import("../ai-connection/ConnectionPanel")');
});

// --- Setup checklist ---

test("setup checklist: n of 3 done, a step opens its section", async () => {
  render(<CollectionSettings {...props({ loadAiSetup: async () => NONE, loadOverview: async () => noneOn })} />);
  const list = await screen.findByRole("region", { name: "Set up Boardmate" });
  within(list).getByText("0 of 3 done");
  fireEvent.click(within(list).getByRole("button", { name: /Choose how people reach AI/ }));
  expect(head(/^AI connection/).getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(within(list).getByRole("button", { name: /Choose which projects/ }));
  expect(head(/^Which projects/).getAttribute("aria-expanded")).toBe("true");
  // The organization page isn't an accordion: both stay open.
  expect(head(/^AI connection/).getAttribute("aria-expanded")).toBe("true");
});

test("setup checklist: steps follow the saved state; saving Which projects completes it and it hides", async () => {
  const onSaveScope = vi.fn(async () => {});
  render(<CollectionSettings {...props({ loadOverview: async () => noneOn, onSaveScope })} />);
  const list = await screen.findByRole("region", { name: "Set up Boardmate" });
  await within(list).findByText("1 of 3 done");
  within(list).getByRole("button", { name: /Choose how people reach AI.*Done/ });
  within(head(/^Which projects/)).getByText("Off");
  fireEvent.click(head(/^Which projects/));
  fireEvent.click(screen.getByRole("radio", { name: /All projects/ }));
  // A draft isn't a choice yet.
  within(list).getByText("1 of 3 done");
  fireEvent.click(within(screen.getByRole("region", { name: "Save" })).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("region", { name: "Set up Boardmate" })).toBeNull());
});

test("setup checklist: a personal key counts as connected; hidden when set up and while loading", async () => {
  const r1 = render(<CollectionSettings {...props({ scopeChosen: true, loadAiSetup: async () => ({ shared: null, personal: true }) })} />);
  await screen.findByText("No shared key · you use your own; others add theirs");
  expect(screen.queryByRole("region", { name: "Set up Boardmate" })).toBeNull();
  r1.unmount();
  render(<CollectionSettings {...props({ loadAiSetup: () => new Promise(() => {}) })} />);
  expect(screen.queryByRole("region", { name: "Set up Boardmate" })).toBeNull();
});

test("the AI summary and the setup checklist refresh after the AI connection panel saves", async () => {
  let setup: AiSetup = NONE;
  const loadAiSetup = vi.fn(async () => setup);
  render(<CollectionSettings {...props({ initialTab: "ai", loadAiSetup, loadOverview: async () => noneOn })} />);
  await screen.findByText("Not set up · share a key, or each person adds their own");
  within(await screen.findByRole("region", { name: "Set up Boardmate" })).getByText("0 of 3 done");
  fireEvent.click(await screen.findByRole("radio", { name: /Shared key/ }));
  fireEvent.input(screen.getByLabelText(/Model/), { target: { value: "gpt-5-mini" } });
  fireEvent.input(screen.getByLabelText(/API key/), { target: { value: "k" } });
  setup = SHARED;
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText("Shared key · OpenAI · gpt-5-mini");
  expect(loadAiSetup).toHaveBeenCalledTimes(2);
  await waitFor(() => within(screen.getByRole("region", { name: "Set up Boardmate" })).getByText("1 of 3 done"));
});

// --- Environment ---

const ALL_OK: EnvironmentReport = { reach: { state: "ok" }, search: { state: "ok" }, analytics: { state: "ok" } };

test("on Server the page says collection: the badge, the intro and the scope's descriptions", async () => {
  const loadEnvironment = vi.fn(async () => ALL_OK);
  render(<CollectionSettings {...props({ environment: { kind: "server", name: "DefaultCollection" }, loadEnvironment, savedScope: { mode: "all", projects: [] } })} />);
  screen.getByRole("heading", { level: 1, name: /Boardmate\s*Collection/ });
  screen.getByText("Settings for the whole collection. Projects set up the rest themselves.");
  screen.getByText("All projects in the collection");
  fireEvent.click(head(/^Which projects/));
  screen.getByText("On for all projects in the collection.");
  await screen.findByRole("heading", { name: "Azure DevOps Server · collection DefaultCollection" });
  screen.getByText("Everything Boardmate needs is available");
  expect(loadEnvironment).toHaveBeenCalledTimes(1);
});

test("on Services the environment card names the organization; the probes run once", async () => {
  const loadEnvironment = vi.fn(async () => ALL_OK);
  render(<CollectionSettings {...props({ loadEnvironment })} />);
  await screen.findByRole("heading", { name: "Azure DevOps Services · organization contoso" });
  await screen.findByText("Shared key · OpenAI · gpt-5-mini");
  expect(loadEnvironment).toHaveBeenCalledTimes(1);
});

test("setup checklist step 3: done when every environment row is ok; it moves to the environment card", async () => {
  const report: EnvironmentReport = { ...ALL_OK, search: { state: "missing" } };
  const r1 = render(<CollectionSettings {...props({ loadAiSetup: async () => NONE, loadOverview: async () => noneOn, loadEnvironment: async () => report })} />);
  const list = await screen.findByRole("region", { name: "Set up Boardmate" });
  await screen.findByText("Missing");
  within(list).getByText("0 of 3 done");
  const card = screen.getByRole("region", { name: "Environment" });
  const scroll = vi.fn();
  card.scrollIntoView = scroll;
  fireEvent.click(within(list).getByRole("button", { name: /Environment check/ }));
  await waitFor(() => expect(scroll).toHaveBeenCalled());
  r1.unmount();
  render(<CollectionSettings {...props({ loadAiSetup: async () => NONE, loadOverview: async () => noneOn, loadEnvironment: async () => ALL_OK })} />);
  await screen.findByText("Everything Boardmate needs is available");
  await waitFor(() => within(screen.getByRole("region", { name: "Set up Boardmate" })).getByText("1 of 3 done"));
  within(screen.getByRole("region", { name: "Set up Boardmate" })).getByRole("button", { name: /Environment check.*Done/ });
});

test("a failed load of the probes shows the environment as couldn't be checked, never ok", async () => {
  render(<CollectionSettings {...props({ loadEnvironment: async () => { throw new Error("chunk") } })} />);
  await screen.findByRole("heading", { name: "Azure DevOps Services · organization contoso" });
  await waitFor(() => expect(screen.getAllByText("Couldn't be checked")).toHaveLength(3));
  screen.getByText("The check couldn't run. Reload the page to try again.");
  expect(screen.queryByText("Couldn't reach it.")).toBeNull();
});

test("the environment check is lazy: the shell and the startup script only import it dynamically", () => {
  for (const file of ["collection-settings.tsx", "index.tsx"]) {
    const code = readFileSync(join(__dirname, file), "utf8");
    for (const m of code.matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gm)) {
      expect(m[1], `${file} imports ${m[1]} statically`).not.toMatch(/EnvironmentCard|environment-check/);
    }
  }
});
