import { test, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import { DEFAULT_DOC_CAPABILITIES } from "@boardmate/shared";
import { DEFAULT_INSIGHTS_SETTINGS } from "@boardmate/shared/src/insights";
import { DEFAULT_CODE_SETTINGS } from "@boardmate/shared/src/code-settings";
import { ProjectSettings, panelFromTab, type ProjectSettingsProps } from "./project-settings";
import type { Persisters, SettingsState } from "./drafts";
import type { FieldRoleRow } from "../api/field-roles-client";

const pair = { parentType: "User Story", childType: "Task", relation: "parent-child" as const };
const testPair = { parentType: "User Story", childType: "Test Case", relation: "tests" as const };

function saved(over: Partial<SettingsState> = {}): SettingsState {
  return {
    enabled: true,
    insights: { ...DEFAULT_INSIGHTS_SETTINGS },
    generator: { pairs: [pair], maxSuggestions: 10, inheritPaths: true },
    caps: { ...DEFAULT_DOC_CAPABILITIES },
    code: { ...DEFAULT_CODE_SETTINGS },
    roles: {},
    hidden: [],
    ...over,
  };
}

function persisters(over: Partial<Persisters> = {}): Persisters {
  return {
    enabled: vi.fn(async () => {}),
    insights: vi.fn(async () => {}),
    generator: vi.fn(async () => {}),
    caps: vi.fn(async () => {}),
    code: vi.fn(async () => {}),
    roles: vi.fn(async () => {}),
    hidden: vi.fn(async () => {}),
    ...over,
  };
}

const rows: FieldRoleRow[] = [
  {
    type: "User Story",
    color: "#009ccc",
    roles: {
      description: { current: { ref: "System.Description", source: "standard" }, suggested: { ref: "System.Description", source: "standard" }, candidates: [{ ref: "System.Description", name: "Description" }, { ref: "Custom.Text", name: "Requirement text" }] },
      acceptance: { current: null, suggested: null, candidates: [] },
      repro: { current: null, suggested: null, candidates: [] },
      priority: { current: null, suggested: null, candidates: [] },
      size: { current: null, suggested: null, candidates: [] },
    },
  },
];

function props(over: Partial<ProjectSettingsProps> = {}): ProjectSettingsProps {
  return {
    managedByOrg: false,
    saved: saved(),
    persist: persisters(),
    discoveredTypePairs: [pair, testPair],
    docSourcesStatus: null,
    ownTemplates: [],
    orgTemplates: [],
    loadFieldRoleRows: async () => rows,
    sources: { loadRepos: async () => [], loadFound: async () => ({ wikis: [], repos: [] }) },
    templates: {
      onCreate: vi.fn(async () => {}),
      onUpdate: vi.fn(async () => {}),
      onDelete: vi.fn(async () => {}),
      loadFields: async () => [],
      loadWikiPages: async () => [],
      loadProjectContext: async () => "",
      onPreview: vi.fn(),
      onPreviewRun: vi.fn(),
      suggestWorkItems: async () => [],
      recentWorkItems: async () => [],
    },
    ...over,
  };
}

const head = (name: RegExp) => screen.getByRole("button", { name });

beforeEach(() => window.localStorage.clear());

test("one page without tabs: heading, Activation and five collapsible panels with summaries", async () => {
  render(<ProjectSettings {...props()} />);
  expect(screen.queryByRole("tab")).toBeNull();
  screen.getByRole("heading", { name: "Boardmate" });
  expect(screen.getByRole("switch", { name: "Boardmate on for the project" }).getAttribute("aria-checked")).toBe("true");
  for (const name of [/^Insights/, /^Break down work item/, /^Sources/, /^Prompt templates/, /^Fields and roles/]) {
    const b = head(name);
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(b.getAttribute("aria-controls")!)).not.toBeNull();
  }
  expect(head(/^Break down work item/).textContent).toContain("1 of 2 pairs on");
  expect(head(/^Sources/).textContent).toContain("1 of 3 on · code off");
  await waitFor(() => expect(head(/^Fields and roles/).textContent).toContain("Types: 1 · custom choices: 0"));
  expect(screen.getByText("No unsaved changes")).toBeTruthy();
});

test("accordion: opening a section closes the others; the content loads lazily and stays mounted", async () => {
  render(<ProjectSettings {...props()} />);
  fireEvent.click(head(/^Break down work item/));
  await screen.findByText("Suggestions per run");
  fireEvent.click(head(/^Insights/));
  expect(head(/^Insights/).getAttribute("aria-expanded")).toBe("true");
  expect(head(/^Break down work item/).getAttribute("aria-expanded")).toBe("false");
  await screen.findByText("Insights is on for the project");
  // The closed section's content stays (hidden): drafts and searches survive.
  expect(screen.getByText("Suggestions per run")).toBeTruthy();
  fireEvent.click(head(/^Insights/));
  expect(head(/^Insights/).getAttribute("aria-expanded")).toBe("false");
  expect(screen.getAllByRole("button").filter((b) => b.getAttribute("aria-expanded") === "true")).toHaveLength(0);
});

test("the open section is reflected in ?tab= (closing removes it)", () => {
  const onTabChange = vi.fn();
  render(<ProjectSettings {...props({ onTabChange })} />);
  fireEvent.click(head(/^Prompt templates/));
  expect(onTabChange).toHaveBeenLastCalledWith("templates");
  fireEvent.click(head(/^Fields and roles/));
  expect(onTabChange).toHaveBeenLastCalledWith("fields");
  fireEvent.click(head(/^Fields and roles/));
  expect(onTabChange).toHaveBeenLastCalledWith("");
});

test("the badges share one pill with a tone", async () => {
  render(<ProjectSettings {...props()} />);
  const pill = (name: RegExp) => head(name).querySelector(".ps-pill")!;
  expect(pill(/^Insights/).textContent).toBe("On");
  expect(pill(/^Insights/).className).toContain("is-ok");
  expect(pill(/^Sources/).textContent).toBe("On");
  await waitFor(() => expect(pill(/^Fields and roles/).textContent).toBe("Suggested"));
  expect(pill(/^Fields and roles/).className).toContain("is-neutral");
});

test("project turned off: yellow line, the panels can't be expanded; unsaved is counted", async () => {
  render(<ProjectSettings {...props()} />);
  fireEvent.click(screen.getByRole("switch"));
  screen.getByText(/Boardmate is off for the project. The settings below are saved but not used/);
  expect((head(/^Insights/) as HTMLButtonElement).disabled).toBe(true);
  screen.getByText("1 unsaved change");
});

test("the organization decides: the notice shows, the panels can be changed even when the project's own choice is off", () => {
  render(<ProjectSettings {...props({ managedByOrg: true, saved: saved({ enabled: false }) })} />);
  screen.getByText(/Turned on for this project by the organization/);
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByText(/Boardmate is off for the project/)).toBeNull();
  expect((head(/^Insights/) as HTMLButtonElement).disabled).toBe(false);
});

test("a change during a save in progress starts no second save and rolls nothing back", async () => {
  let release!: () => void;
  const persist = persisters({ enabled: vi.fn(() => new Promise<void>((r) => (release = r))) });
  render(<ProjectSettings {...props({ persist })} />);
  fireEvent.click(screen.getByRole("switch"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  fireEvent.click(screen.getByRole("switch"));
  expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  release();
  await screen.findByText("1 unsaved change");
  expect(persist.enabled).toHaveBeenCalledTimes(1);
});

test("shared save bar: Save writes only changed sections, Undo resets", async () => {
  const persist = persisters();
  render(<ProjectSettings {...props({ persist })} />);
  fireEvent.click(head(/^Break down work item/));
  const box = await screen.findByRole("button", { name: /Test Case/ });
  fireEvent.click(box);
  await screen.findByText("1 unsaved change");
  expect(head(/^Break down work item/).textContent).toContain("2 of 2 pairs on");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await screen.findByText("No unsaved changes");
  fireEvent.click(box);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(persist.generator).toHaveBeenCalledWith({ pairs: [pair, testPair], maxSuggestions: 10, inheritPaths: true }));
  expect(persist.insights).not.toHaveBeenCalled();
  await screen.findByText("Saved ✓");
});

test("partly failed save: the section that wasn't saved is named and stays unsaved", async () => {
  const persist = persisters({ enabled: vi.fn(async () => Promise.reject(new Error("409"))) });
  render(<ProjectSettings {...props({ persist })} />);
  fireEvent.click(head(/^Break down work item/));
  fireEvent.click(await screen.findByRole("button", { name: /Test Case/ }));
  fireEvent.click(screen.getByRole("switch"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Activation (409)");
  expect(alert.textContent).toContain("Everything else is saved");
  screen.getByText("1 unsaved change");
});

test("?tab=templates (the hub's link) opens Prompt templates; panel IDs map", async () => {
  render(<ProjectSettings {...props({ initialTab: "templates" })} />);
  expect(head(/^Prompt templates/).getAttribute("aria-expanded")).toBe("true");
  expect(head(/^Insights/).getAttribute("aria-expanded")).toBe("false");
  await screen.findByRole("button", { name: "New template" });
  expect(panelFromTab("insights")).toBe("insights");
  expect(panelFromTab("generator")).toBe("generator");
  expect(panelFromTab("prompt-templates")).toBe("templates");
  expect(panelFromTab("sources")).toBe("sources");
  expect(panelFromTab("fields")).toBe("fields");
  expect(panelFromTab("unknown")).toBeUndefined();
});

test("an Insights section that couldn't be read shows the error and is never counted", async () => {
  render(<ProjectSettings {...props({ saved: saved({ insights: null }), initialTab: "insights" })} />);
  within(screen.getByRole("region", { name: /^Insights/ })).getByRole("alert");
});

test("a Break down section that couldn't be read shows the error and is never saved", async () => {
  render(<ProjectSettings {...props({ saved: saved({ generator: null }), initialTab: "generator" })} />);
  within(screen.getByRole("region", { name: /^Break down/ })).getByRole("alert");
});

test("a field choice in the table becomes an unsaved change and is saved with the save bar", async () => {
  const persist = persisters();
  render(<ProjectSettings {...props({ persist, initialTab: "fields" })} />);
  const cell = await screen.findByRole("button", { name: /Description for User Story: Description/ });
  fireEvent.click(cell);
  const select = screen.getByRole("combobox", { name: /Description for User Story/ }) as HTMLSelectElement;
  select.value = "Custom.Text";
  fireEvent(select, new Event("change", { bubbles: true }));
  await screen.findByText("1 unsaved change");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(persist.roles).toHaveBeenCalledWith({ "User Story": { description: "Custom.Text" } }));
});

test("turning the project on and saving reads the project's state again", async () => {
  const onActivated = vi.fn();
  const loadFieldRoleRows = vi.fn<() => Promise<FieldRoleRow[] | null>>().mockResolvedValueOnce(null).mockResolvedValue(rows);
  render(<ProjectSettings {...props({ saved: saved({ enabled: false }), onActivated, loadFieldRoleRows })} />);
  await waitFor(() => expect(loadFieldRoleRows).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("switch"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText("Saved ✓");
  expect(onActivated).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(head(/^Fields and roles/).textContent).toContain("Types: 1 · custom choices: 0"));
  expect(loadFieldRoleRows).toHaveBeenCalledTimes(2);
});

test("a save that doesn't turn the project on reads nothing again", async () => {
  const onActivated = vi.fn();
  render(<ProjectSettings {...props({ onActivated })} />);
  fireEvent.click(screen.getByRole("switch"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText("Saved ✓");
  expect(onActivated).not.toHaveBeenCalled();
});
