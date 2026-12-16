import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import { TemplateDrawer, type TemplateDrawerProps } from "./TemplateDrawer";
import type { OrgTemplateOps, TemplateOps } from "./TemplatesPanel";
import type { SseChunk } from "@boardmate/shared";
import type { StoredPromptTemplate } from "./template-store";
import type { WikiPageOption } from "../api/wiki-pages-client";

const fields = [
  { refName: "System.Description", name: "Description", type: "html" as const, types: ["Bug", "Custom type"] },
  { refName: "Custom.Risk", name: "Risk", type: "html" as const, types: ["Custom type"] },
  { refName: "Custom.Code", name: "Code", type: "string" as const, types: ["Custom type"] },
];
const pages: WikiPageOption[] = [
  { ref: "wiki:a", title: "Definition of Done", path: "/Team/Definition of Done", wiki: "P.wiki" },
  { ref: "wiki:b", title: "Definition of Ready", path: "/Team/Definition of Ready", wiki: "P.wiki" },
  { ref: "wiki:c", title: "Architecture", path: "/Architecture", wiki: "web" },
  { ref: "wiki:d", title: "Writing rules", path: "/Writing rules", wiki: "P.wiki" },
];
const existing: StoredPromptTemplate = {
  id: "t1", feature: "description", title: "Our template", description: "", system: "Do X", target: "System.Description", types: ["Bug"],
};

function ops(over: Partial<TemplateOps> = {}): TemplateOps {
  return {
    onCreate: vi.fn(async () => {}),
    onUpdate: vi.fn(async () => {}),
    onDelete: vi.fn(async () => {}),
    loadFields: async () => fields,
    loadWikiPages: async () => pages,
    loadProjectContext: async () => "We are team Tailspin.",
    projectContextUrl: "https://ado/p/_apps/hub/x.boards-hub?view=context",
    onPreview: vi.fn(),
    onPreviewRun: vi.fn(),
    suggestWorkItems: async () => [],
    recentWorkItems: async () => [],
    ...over,
  };
}

function renderDrawer(over: Partial<TemplateDrawerProps> = {}) {
  const onClose = vi.fn();
  const o = over.ops ?? ops();
  render(<TemplateDrawer start={{ kind: "new" }} ops={o} wikiEnabled onClose={onClose} {...over} />);
  return { onClose, ops: o };
}

const choose = (el: HTMLElement, value: string) => {
  (el as HTMLSelectElement).value = value;
  fireEvent(el, new Event("change", { bubbles: true }));
};

test("the drawer is a modal dialog with focus on Name; the project context status links to the hub", async () => {
  renderDrawer();
  const dialog = screen.getByRole("dialog", { name: "New template" });
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  await screen.findByText("filled in, 21 characters");
  expect(screen.getByRole("link", { name: /Show/ }).getAttribute("href")).toContain("view=context");
});

test("layout (S6b): the header names the project; Name and Writes to side by side; the types as toggle pills; Try it", async () => {
  renderDrawer({ ops: ops({ projectName: "Tailspin" }) });
  const dialog = screen.getByRole("dialog", { name: "New template" });
  within(dialog).getByText("Project template · Tailspin");
  expect(screen.getByLabelText("Name").closest(".td-row")).toBe(screen.getByLabelText("Writes to").closest(".td-row"));
  // "Insert:" with the variables as chips; the accessible name keeps the {{…}} form.
  const vars = screen.getByRole("group", { name: "Insert:" });
  expect(within(vars).getByRole("button", { name: "Insert {{title}}" }).textContent).toBe("title");
  const types = screen.getByRole("group", { name: /Applies to types/ });
  const bug = await within(types).findByRole("button", { name: /Bug/ });
  expect(bug.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(bug);
  expect(within(types).getByRole("button", { name: /Bug/ }).getAttribute("aria-pressed")).toBe("true");
  const trial = screen.getByRole("region", { name: "Try it" });
  await within(trial).findByRole("button", { name: "Run" });
});

test("pinned wiki pages are rows with the page's path and an unpin ×", async () => {
  renderDrawer({ start: { kind: "edit", template: { ...existing, wikiPages: ["wiki:a"] } } });
  const row = (await screen.findByText("/Team/Definition of Done")).closest(".td-pin") as HTMLElement;
  within(row).getByText("P.wiki");
  within(row).getByRole("button", { name: "Remove Definition of Done" });
});

test("without the project's name the header falls back to the template's name", () => {
  renderDrawer({ start: { kind: "edit", template: existing } });
  screen.getByText("Our template · project template");
});

test("without project context: 'No project context yet – write one'", async () => {
  renderDrawer({ ops: ops({ loadProjectContext: async () => "  " }) });
  await screen.findByRole("link", { name: /No project context yet – write one/ });
});

test("new template: name, instruction, variable at the caret, Writes to and types; Save calls onCreate", async () => {
  const { ops: o, onClose } = renderDrawer();
  await screen.findByRole("option", { name: "Risk" });
  fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Risk" } });
  const system = screen.getByLabelText("Instruction") as HTMLTextAreaElement;
  fireEvent.input(system, { target: { value: "AB" } });
  system.setSelectionRange(1, 1);
  const titleButton = screen.getByRole("button", { name: "Insert {{title}}" });
  expect(titleButton.getAttribute("title")).toBe("The work item's title.");
  fireEvent.click(titleButton);
  expect(system.value).toBe("A{{title}}B");
  // "+ N more" shows the rest.
  expect(screen.queryByRole("button", { name: "Insert {{tags}}" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /\+ \d+ more/ }));
  screen.getByRole("button", { name: "Insert {{tags}}" });
  choose(screen.getByLabelText("Writes to"), "Custom.Risk");
  fireEvent.click(screen.getByRole("button", { name: /Custom type/ }));
  fireEvent.click(screen.getByRole("button", { name: "Save template" }));
  await waitFor(() => expect(o.onCreate).toHaveBeenCalled());
  expect(o.onCreate).toHaveBeenCalledWith(expect.objectContaining({ title: "Risk", system: "A{{title}}B", target: "Custom.Risk", types: ["Custom type"] }));
  expect(onClose).toHaveBeenCalledWith("saved");
});

test("Writes to: a string field locks the format; several fields and review", async () => {
  renderDrawer();
  await screen.findByRole("option", { name: "Code" });
  choose(screen.getByLabelText("Writes to"), "Custom.Code");
  expect((screen.getByLabelText("Format") as HTMLSelectElement).disabled).toBe(true);
  choose(screen.getByLabelText("Writes to"), "__multi");
  screen.getByRole("group", { name: "Fields" });
  choose(screen.getByLabelText("Writes to"), "__review");
  expect((screen.getByLabelText("Format") as HTMLSelectElement).value).toBe("checklist");
});

test("the help shows in the drawer without closing it or losing the draft", () => {
  const { onClose } = renderDrawer();
  fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Draft" } });
  const toggle = screen.getByRole("button", { name: "How templates work" });
  fireEvent.click(toggle);
  screen.getByText(/project before organization before standard/);
  screen.getByRole("button", { name: "Hide help" });
  expect(onClose).not.toHaveBeenCalled();
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Draft");
});

test("pinned wiki pages: searchable list per wiki, pinned are marked, at most 3, × removes", async () => {
  const { ops: o } = renderDrawer({ start: { kind: "edit", template: { ...existing, wikiPages: ["wiki:a"] } } });
  const combo = await screen.findByRole("combobox", { name: "Search wiki pages" });
  fireEvent.focus(combo);
  const list = screen.getByRole("listbox");
  within(list).getByRole("group", { name: "P.wiki" });
  within(list).getByRole("group", { name: "web" });
  within(within(list).getByRole("option", { name: /Definition of Done/ })).getByText("✓ pinned");
  fireEvent.click(within(list).getByRole("option", { name: /Architecture/ }));
  fireEvent.focus(combo);
  fireEvent.input(combo, { target: { value: "ready" } });
  fireEvent.keyDown(combo, { key: "Enter" });
  expect((screen.getByRole("combobox", { name: "Search wiki pages" }) as HTMLInputElement).disabled).toBe(true);
  screen.getByText(/Three pages are pinned/);
  fireEvent.click(screen.getByRole("button", { name: "Remove Architecture" }));
  fireEvent.click(screen.getByRole("button", { name: "Save template" }));
  await waitFor(() => expect(o.onUpdate).toHaveBeenCalled());
  expect((o.onUpdate as ReturnType<typeof vi.fn>).mock.calls[0]![0].wikiPages).toEqual(["wiki:a", "wiki:b"]);
});

test("Wiki off under sources: pages can't be pinned and that's explained", async () => {
  renderDrawer({ wikiEnabled: false });
  await screen.findByText(/^Wiki is off under Sources/);
  expect(screen.queryByRole("combobox", { name: "Search wiki pages" })).toBeNull();
});

test("Escape closes an untouched drawer; with changes it asks first", () => {
  const { onClose } = renderDrawer();
  const dialog = screen.getByRole("dialog");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(onClose).toHaveBeenCalledWith();
});

test("Escape with unsaved changes: confirmation with focus; Keep editing keeps the draft", async () => {
  const { onClose } = renderDrawer();
  fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Draft" } });
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  screen.getByText(/unsaved changes/);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close without saving" })));
  fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Draft");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Name")));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Close without saving" }));
  expect(onClose).toHaveBeenCalledWith();
});

test("the focus trap: Tab from the last goes to the first and Shift+Tab back", () => {
  renderDrawer();
  const dialog = screen.getByRole("dialog");
  const focusables = [...dialog.querySelectorAll<HTMLElement>("button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea,a[href]")];
  const last = focusables[focusables.length - 1]!;
  last.focus();
  fireEvent.keyDown(dialog, { key: "Tab" });
  expect(document.activeElement).toBe(focusables[0]);
  fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(last);
});

test("Delete only exists for the project's template and requires confirmation", async () => {
  const { ops: o, onClose } = renderDrawer({ start: { kind: "edit", template: existing } });
  screen.getByRole("dialog", { name: "Edit template" });
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(o.onDelete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Delete template" }));
  await waitFor(() => expect(o.onDelete).toHaveBeenCalledWith("t1"));
  expect(onClose).toHaveBeenCalledWith("deleted");
});

test("a new template has no Delete; a save error is shown", async () => {
  renderDrawer({ ops: ops({ onCreate: vi.fn(async () => Promise.reject(new Error("denied"))) }) });
  expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  fireEvent.input(screen.getByLabelText("Name"), { target: { value: "X" } });
  fireEvent.input(screen.getByLabelText("Instruction"), { target: { value: "Do X" } });
  fireEvent.click(screen.getByRole("button", { name: "Save template" }));
  await screen.findByText(/denied/);
});

// --- Organization mode ---

async function* run(chunks: SseChunk[]) {
  for (const c of chunks) yield c;
}

function orgOps(over: Partial<OrgTemplateOps> = {}): OrgTemplateOps {
  const onPreview = vi.fn(async () => ({ system: "S", user: "U", chars: 1, approxTokens: 1 }));
  const onPreviewRun = vi.fn(() => run([{ type: "delta", text: "Answer" } as SseChunk, { type: "done" } as SseChunk]));
  return {
    onCreate: vi.fn(async () => {}),
    onUpdate: vi.fn(async () => {}),
    onDelete: vi.fn(async () => {}),
    loadFields: async () => [],
    trialProjects: async () => [{ id: "p1", name: "Tailspin" }, { id: "p2", name: "Finance" }],
    trialFor: vi.fn(() => ({
      onPreview,
      onPreviewRun,
      suggestWorkItems: async () => [],
      recentWorkItems: async () => [{ id: 7, title: "The work item", type: "Bug", state: "New" }],
      loadProjectContext: async () => "Finance context.",
    })),
    ...over,
  };
}

test("the organization's drawer: no project context, no pinned wiki pages; saves via onCreate", async () => {
  const ops = orgOps();
  const onClose = vi.fn();
  render(<TemplateDrawer scope="org" start={{ kind: "new" }} ops={ops} onClose={onClose} />);
  screen.getByText("The template shows in all projects. The project's own context is sent along when the template runs.");
  screen.getByText("Wiki pages are pinned per project.");
  expect(screen.queryByRole("combobox", { name: "Search wiki pages" })).toBeNull();
  expect(screen.queryByText(/project context yet/)).toBeNull();
  fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Org template" } });
  fireEvent.input(screen.getByLabelText("Instruction"), { target: { value: "Do Y" } });
  fireEvent.click(screen.getByRole("button", { name: "Save template" }));
  await waitFor(() => expect(ops.onCreate).toHaveBeenCalledWith(expect.objectContaining({ title: "Org template", system: "Do Y" })));
  expect(onClose).toHaveBeenCalledWith("saved");
});

test("the organization's Trial run: choose a project (searchable), then a work item in that project; the project's context is shown", async () => {
  const ops = orgOps();
  render(<TemplateDrawer scope="org" start={{ kind: "edit", template: existing }} ops={ops} onClose={vi.fn()} />);
  const search = await screen.findByRole("searchbox", { name: "Project to run in" });
  fireEvent.input(search, { target: { value: "fin" } });
  expect(screen.queryByRole("button", { name: "Tailspin" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Finance" }));
  expect(ops.trialFor).toHaveBeenCalledWith("p2");
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Change project"));
  screen.getByText("Finance");
  const combo = await screen.findByRole("combobox", { name: "Work item to run on" });
  fireEvent.focus(combo);
  fireEvent.click(await screen.findByRole("option", { name: /#7 The work item/ }));
  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  await screen.findByText("Answer");
  const bound = (ops.trialFor as ReturnType<typeof vi.fn>).mock.results[0]!.value;
  expect(bound.onPreview).toHaveBeenCalledWith(expect.objectContaining({ system: "Do X" }), 7);
  screen.getByText("Finance context.");
  fireEvent.click(screen.getByRole("button", { name: "Change project" }));
  const again = await screen.findByRole("searchbox", { name: "Project to run in" });
  await waitFor(() => expect(document.activeElement).toBe(again));
});

test("the organization's Trial run without enabled projects explains why", async () => {
  render(<TemplateDrawer scope="org" start={{ kind: "new" }} ops={orgOps({ trialProjects: async () => [] })} onClose={vi.fn()} />);
  await screen.findByText("No project has Boardmate turned on.");
});

test("saving an edit sends the etag from the list read; a conflict is shown", async () => {
  const onUpdate = vi.fn(async () => Promise.reject(new Error("This template was changed by someone else")));
  renderDrawer({ start: { kind: "edit", template: { ...existing, etag: 7 } }, ops: ops({ onUpdate }) });
  fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Renamed" } });
  fireEvent.click(screen.getByRole("button", { name: "Save template" }));
  await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: "t1", title: "Renamed", etag: 7 })));
  await screen.findByText(/changed by someone else/);
});
