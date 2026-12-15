import { test, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/preact";
import { DEFAULT_TEMPLATES } from "@boardmate/shared/src/default-templates";
import { TemplatesPanel, type OrgTemplateOps, type TemplateOps, type TemplatesPanelProps } from "./TemplatesPanel";
import type { StoredPromptTemplate } from "./template-store";

const own: StoredPromptTemplate[] = [
  { id: "p1", feature: "review", format: "checklist", title: "Our DoD check", description: "Reviews against DoD", system: "S", wikiPages: ["wiki:x"] },
];
const org: StoredPromptTemplate[] = [{ id: "o1", feature: "description", title: "Contoso: security requirements", description: "Permissions", system: "Org instruction", target: "System.Description" }];

function ops(over: Partial<TemplateOps> = {}): TemplateOps {
  return {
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
    ...over,
  };
}

function renderPanel(over: Partial<TemplatesPanelProps> = {}) {
  const onHidden = vi.fn();
  render(<TemplatesPanel own={own} org={org} hidden={[]} onHidden={onHidden} wikiEnabled ops={ops()} {...over} />);
  return { onHidden };
}

beforeEach(() => window.localStorage.clear());

test("filter pills with counts (aria-pressed); the groups Project, Organization and Standard per category", () => {
  renderPanel();
  const n = DEFAULT_TEMPLATES.length;
  const filters = screen.getByRole("group", { name: "Show templates" });
  const all = within(filters).getByRole("button", { name: `All ${n + 2}` });
  expect(all.getAttribute("aria-pressed")).toBe("true");
  within(filters).getByRole("button", { name: `Standard ${n}` });
  within(filters).getByRole("button", { name: "Organization 1" });
  fireEvent.click(within(filters).getByRole("button", { name: "Project 1" }));
  expect(within(filters).getByRole("button", { name: "Project 1" }).getAttribute("aria-pressed")).toBe("true");
  screen.getByRole("heading", { name: "Project" });
  expect(screen.queryByRole("heading", { name: "Organization" })).toBeNull();
  fireEvent.click(all);
  screen.getByRole("heading", { name: "Organization" });
  expect(screen.getAllByRole("heading", { name: /^Standard · / }).length).toBeGreaterThan(1);
});

test("a row: name, badges (wiki pages), description and the field chip; the actions in order Edit/Copy, Hide, Details", () => {
  renderPanel({ own: [...own, { ...own[0]!, id: "p2", title: "Two pages", wikiPages: ["wiki:a", "wiki:b"], target: "System.Description" }] });
  const p1 = document.querySelector('[data-template-id="p1"]') as HTMLElement;
  within(p1).getByText("1 wiki page");
  within(p1).getByText("Reviews against DoD");
  // A checklist review writes no field.
  expect(within(p1).getByText("Text only").className).toContain("tp-tag");
  const p2 = document.querySelector('[data-template-id="p2"]') as HTMLElement;
  within(p2).getByText("2 wiki pages");
  within(p2).getByText("Description");
  within(p1).getByRole("button", { name: "Edit" });
  const std = document.querySelector('[data-template-id="default-title"]') as HTMLElement;
  expect(within(std.querySelector(".tp-actions") as HTMLElement).getAllByRole("button").map((b) => b.textContent)).toEqual(["Copy", "Hide", "Details"]);
  const orgRow = document.querySelector('[data-template-id="o1"]') as HTMLElement;
  expect(within(orgRow.querySelector(".tp-actions") as HTMLElement).getAllByRole("button").map((b) => b.textContent)).toEqual(["Hide", "Details"]);
});

test("the footer says Hide and Show are saved with the save bar", () => {
  renderPanel();
  screen.getByText("Hide and Show are saved with Save at the bottom of the page.");
});

test("wording: project and hide/show, never 'custom' or 'disable'", () => {
  renderPanel();
  const text = document.body.textContent ?? "";
  expect(text).not.toMatch(/disable|deactivat|custom templates/i);
  expect(screen.getAllByRole("button", { name: "Hide" }).length).toBeGreaterThan(1);
});

test("Hide and Show change the draft; a hidden template is gray with the Hidden badge", () => {
  const { onHidden } = renderPanel({ hidden: ["default-title"] });
  const orgRow = screen.getByText("Contoso: security requirements").closest("li")!;
  fireEvent.click(within(orgRow).getByRole("button", { name: "Hide" }));
  expect(onHidden).toHaveBeenLastCalledWith(["default-title", "o1"]);
  const titleRow = document.querySelector('[data-template-id="default-title"]') as HTMLElement;
  expect(titleRow.className).toContain("is-inactive");
  within(titleRow).getByText("Hidden");
  // One button per action: the details are called Details, so Show only means showing the template again.
  expect(within(titleRow).getAllByRole("button", { name: "Show" })).toHaveLength(1);
  fireEvent.click(within(titleRow).getByRole("button", { name: "Show" }));
  expect(onHidden).toHaveBeenLastCalledWith([]);
});

test("Details expands the instruction; the search filters", () => {
  renderPanel();
  const orgRow = screen.getByText("Contoso: security requirements").closest("li")!;
  const show = within(orgRow).getByRole("button", { name: "Details" });
  fireEvent.click(show);
  expect(show.getAttribute("aria-expanded")).toBe("true");
  within(orgRow).getByText("Org instruction");
  fireEvent.input(screen.getByRole("searchbox", { name: "Search templates" }), { target: { value: "DoD" } });
  screen.getByRole("button", { name: "All 1" });
});

test("a standard template's HTML example shows as readable text, not raw tags", () => {
  renderPanel();
  const row = document.querySelector('[data-template-id="default-description"]') as HTMLElement;
  fireEvent.click(within(row).getByRole("button", { name: "Details" }));
  const example = within(row).getByText("Example (style and form only)").nextElementSibling as HTMLElement;
  expect(example.textContent).not.toMatch(/<\/?(p|ul|li)>/);
  expect(example.textContent).toMatch(/^- /m);
});

test("a standard template whose target field a type lacks is marked (Agile's Feature has no Acceptance criteria)", () => {
  const role = (has: boolean) => ({ current: null, suggested: has ? { ref: "Microsoft.VSTS.Common.AcceptanceCriteria", source: "standard" as const } : null, candidates: [] });
  const roles = (acceptance: boolean) => ({ description: role(true), acceptance: role(acceptance), repro: role(false), priority: role(false), size: role(false) });
  renderPanel({
    typeCategories: { Feature: "Microsoft.FeatureCategory", "User Story": "Microsoft.RequirementCategory" },
    fieldRoleRows: [{ type: "Feature", roles: roles(false) }, { type: "User Story", roles: roles(true) }],
    roleMapping: {},
  });
  const done = document.querySelector('[data-template-id="default-feature-done"]') as HTMLElement;
  within(done).getByText("Not available for Feature in this project: no Acceptance criteria field");
  // The requirement's scenarios have the field; templates writing the description are unaffected.
  const scenarios = document.querySelector('[data-template-id="default-criteria-scenarios"]') as HTMLElement;
  expect(scenarios.textContent).not.toContain("Not available");
  const goal = document.querySelector('[data-template-id="default-feature-goal"]') as HTMLElement;
  expect(goal.textContent).not.toContain("Not available");
});

test("the unsaved field mapping counts: a type mapped to \"none\" lacks the field, a mapped field gives it back", () => {
  const role = (has: boolean) => ({ current: null, suggested: has ? { ref: "Microsoft.VSTS.Common.AcceptanceCriteria", source: "standard" as const } : null, candidates: [{ ref: "Custom.Done", name: "Done" }] });
  const roles = (acceptance: boolean) => ({ description: role(true), acceptance: role(acceptance), repro: role(false), priority: role(false), size: role(false) });
  const rows = [{ type: "Feature", roles: roles(false) }, { type: "User Story", roles: roles(true) }];
  const typeCategories = { Feature: "Microsoft.FeatureCategory", "User Story": "Microsoft.RequirementCategory" };
  renderPanel({ typeCategories, fieldRoleRows: rows, roleMapping: { Feature: { acceptance: "Custom.Done" }, "User Story": { acceptance: null } } });
  const done = document.querySelector('[data-template-id="default-feature-done"]') as HTMLElement;
  expect(done.textContent).not.toContain("Not available");
  const scenarios = document.querySelector('[data-template-id="default-criteria-scenarios"]') as HTMLElement;
  within(scenarios).getByText("Not available for User Story in this project: no Acceptance criteria field");
});

test("How templates work is a link in the info box, collapsed at first, and the state is remembered", async () => {
  renderPanel();
  const toggle = screen.getByRole("button", { name: /How templates work/ });
  expect(toggle.closest(".ps-info")).not.toBeNull();
  within(toggle.closest(".ps-info") as HTMLElement).getByText(/Project templates win over organization and standard ones/);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  await screen.findByRole("heading", { name: "What the AI gets" });
  screen.getByText(/The project context, if it's filled in/);
  for (const h of ["Which template applies", "Safety", "Variables", "Format", "Tips"]) screen.getByRole("heading", { name: h });
  cleanup();
  renderPanel();
  expect(screen.getByRole("button", { name: /How templates work/ }).getAttribute("aria-expanded")).toBe("true");
});

test("New template and Edit open the drawer; Copy fills it with the standard template", async () => {
  renderPanel();
  fireEvent.click(screen.getByRole("button", { name: "New template" }));
  const dialog = await screen.findByRole("dialog", { name: "New template" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const std = document.querySelector(`[data-template-id="${DEFAULT_TEMPLATES[0]!.id}"]`) as HTMLElement;
  fireEvent.click(within(std).getByRole("button", { name: "Copy" }));
  const copy = await screen.findByRole("dialog", { name: "New template" });
  expect((within(copy).getByLabelText("Name") as HTMLInputElement).value).toBe(`${DEFAULT_TEMPLATES[0]!.title} (copy)`);
});

// --- Organization mode ---

function orgOps(): OrgTemplateOps {
  return {
    onCreate: vi.fn(async () => {}),
    onUpdate: vi.fn(async () => {}),
    onDelete: vi.fn(async () => {}),
    loadFields: async () => [],
    trialProjects: async () => [],
    trialFor: vi.fn(),
  };
}

test("organization mode: the filters All, Standard and Organization; Edit, no Hide and no Project", async () => {
  const ops = orgOps();
  const org2 = [...org, { id: "o2", feature: "description", title: "Contoso: plain language", description: "Plain language", system: "S" }];
  render(<TemplatesPanel scope="org" org={org2} ops={ops} hiddenIn={new Map([["o1", 2]])} />);
  const n = DEFAULT_TEMPLATES.length;
  screen.getByRole("button", { name: `All ${n + 2}` });
  screen.getByRole("button", { name: `Standard ${n}` });
  screen.getByRole("button", { name: "Organization 2" });
  expect(screen.queryByRole("button", { name: /^Project/ })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Project" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Hide" })).toBeNull();
  screen.getByText("Permissions · hidden in projects: 2");
  screen.getByText("Plain language · shown in all projects");
  screen.getByText(/Organization templates show in all projects/);
  // Nothing to hide in the organization: no note about the save bar.
  expect(screen.queryByText(/Hide and Show are saved/)).toBeNull();
  // The standard templates: Details and Copy.
  const std = document.querySelector(`[data-template-id="${DEFAULT_TEMPLATES[0]!.id}"]`) as HTMLElement;
  within(std).getByRole("button", { name: "Details" });
  fireEvent.click(within(std).getByRole("button", { name: "Copy" }));
  const copy = await screen.findByRole("dialog", { name: "New template" });
  within(copy).getByText("Organization template");
  fireEvent.click(within(copy).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const orgRow = screen.getByText("Contoso: security requirements").closest("li")!;
  fireEvent.click(within(orgRow).getByRole("button", { name: "Edit" }));
  const edit = await screen.findByRole("dialog", { name: "Edit template" });
  within(edit).getByText("Contoso: security requirements · organization template");
});

test("organization mode without the overview: no row about hidden projects; the help state is remembered separately", () => {
  render(<TemplatesPanel scope="org" org={org} ops={orgOps()} />);
  screen.getByText("Permissions");
  fireEvent.click(screen.getByRole("button", { name: /How templates work/ }));
  expect(window.localStorage.getItem("dt.org.templatesHelpOpen")).toBe("1");
  expect(window.localStorage.getItem("dt.project.templatesHelpOpen")).toBeNull();
});
