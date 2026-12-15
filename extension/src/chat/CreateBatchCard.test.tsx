import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import type { CreateProposal, CreateWorkItemResponse, ProjectPathsResponse, WorkItemTypeAppearance } from "@boardmate/shared";
import { CreateBatchCard, type CreateBatchCardProps } from "./CreateBatchCard";
import { fill, t } from "../i18n/en-cards";
import { MaybeCreatedError } from "../chat-local/local-writes";

const A: CreateProposal = {
  type: "Task",
  title: "Create confirmation email",
  description: "Design the template.\nSend after sign-up.",
  iterationPath: "Proj\\Sprint 5",
  areaPath: "Proj",
};
const B: CreateProposal = { type: "Task", title: "Log sends", parentId: 2 };
const C: CreateProposal = { type: "User Story", title: "Confirm account", acceptanceCriteria: "Given …" };

const TREE: Record<"iteration" | "area", ProjectPathsResponse> = {
  iteration: { paths: ["Proj", "Proj\\Sprint 5", "Proj\\Sprint 6"], current: "Proj\\Sprint 5", next: "Proj\\Sprint 6" },
  area: { paths: ["Proj", "Proj\\Team A"] },
};

export function renderBatch(over: Partial<CreateBatchCardProps> = {}) {
  let next = 100;
  const onCreate = vi.fn(async (p: CreateProposal): Promise<CreateWorkItemResponse> => ({ id: next++, title: p.title, type: p.type, state: "New" }));
  const props: CreateBatchCardProps = {
    raws: [A, B],
    appearanceFor: () => undefined,
    renderRef: (id, key) => <span key={key}>{`ref-${id}`}</span>,
    workItemUrl: (id) => `https://ado/${id}`,
    onCreate,
    onRunning: vi.fn(),
    knownPaths: { iteration: [], area: [] },
    loadPaths: async (kind) => TREE[kind],
    ...over,
  };
  const utils = render(<CreateBatchCard {...props} />);
  return { ...utils, props, onCreate };
}

const rows = () => screen.queryAllByRole("listitem").filter((li) => li.classList.contains("batch-row"));
const editButton = (title: string) => screen.getByRole("button", { name: `${t("chat.editDetails")}: ${title}` });
/** The row's in-place title field (K4). */
const titleBox = (row: HTMLElement) => within(row).getByRole("textbox", { name: /^Title, / }) as HTMLInputElement;
/** The row's sprint or area chip (K3). */
const chip = (row: HTMLElement, label: "Sprint" | "Area") => within(row).getByRole("button", { name: new RegExp(`^${label}:`) });
/** "✓ Created ref-100 and ref-101" once every row that was run is created (X5). */
const findCreated = (ids: number[]) =>
  waitFor(() => expect(document.querySelector(".batch-progress")?.textContent).toBe(createdLine(ids)));
const createdLine = (ids: number[]) =>
  `${t("chat.created")} ${ids.map((id) => `ref-${id}`).join(", ").replace(/, (ref-\d+)$/, ` ${t("chat.and")} $1`)}`;

test("one row per valid suggestion; invalid ones are dropped; no valid ones → nothing", () => {
  renderBatch({ raws: [A, { type: "", title: "x" }, B, "junk"] });
  expect(rows()).toHaveLength(2);
  const { container } = renderBatch({ raws: [{ title: "no type" }] });
  expect(container.querySelector(".create-batch")).toBeNull();
});

test("read mode: type icon, title, the first line of the description, labels for sprint and area", () => {
  const look: WorkItemTypeAppearance = { name: "Task", color: "#f2cb1d", iconDataUri: "data:image/svg+xml;base64,PHN2Zy8+", states: {} };
  renderBatch({ appearanceFor: (type) => (type === "Task" ? look : undefined) });
  const row = rows()[0];
  expect(row.querySelector("img")?.getAttribute("src")).toBe(look.iconDataUri);
  expect(titleBox(row).value).toBe("Create confirmation email");
  within(row).getByText("Design the template.");
  expect(within(row).queryByText(/Send after sign-up/)).toBeNull();
  // The labels tell sprint from area: "Sprint: <last segment>" and "Area: <path>" (the root whole),
  // with their own icon, the whole path in title and for screen readers.
  const [sprint, area] = [...row.querySelectorAll(".batch-chip")] as HTMLElement[];
  expect(sprint.textContent).toBe(`${t("chat.createIteration")}: Sprint 5Proj\\Sprint 5`);
  expect(sprint.title).toBe(`${t("chat.createIteration")}: Proj\\Sprint 5`);
  expect(within(sprint).getByText("Sprint 5").getAttribute("aria-hidden")).toBe("true");
  expect(within(sprint).getByText("Proj\\Sprint 5").classList.contains("sr-only")).toBe(true);
  expect(area.textContent).toBe(`${t("chat.createArea")}: Proj`);
  expect(area.title).toBe(`${t("chat.createArea")}: Proj`);
  const icons = [sprint, area].map((c) => c.querySelector("svg"));
  expect(icons.every((svg) => svg?.getAttribute("aria-hidden") === "true")).toBe(true);
  expect(icons[0]!.innerHTML).not.toBe(icons[1]!.innerHTML);
  // Without iteration: no sprint (ADO puts it in the root); without area: the project default.
  within(rows()[1]).getByText(t("chat.noSprint"));
  within(rows()[1]).getByText(t("chat.pathDefault"));
  within(rows()[1]).getByText("ref-2");
  // Description and AC aren't open until Edit details.
  expect(screen.queryByLabelText(t("chat.createDescriptionLabel"))).toBeNull();
});

test("K3: the chips are buttons that open the row's picker; the root iteration shows as 'No sprint'", async () => {
  renderBatch({ raws: [A, { ...B, iterationPath: "Proj" }] });
  const sprint = chip(rows()[0], "Sprint");
  expect(sprint.getAttribute("aria-expanded")).toBe("false");
  expect(within(rows()[0]).queryByRole("combobox")).toBeNull();
  fireEvent.click(sprint);
  expect(sprint.getAttribute("aria-expanded")).toBe("true");
  const box = within(rows()[0]).getByRole("combobox", { name: t("chat.createIteration") });
  // The keyboard continues in the picker.
  await waitFor(() => expect(document.activeElement).toBe(box));
  // Opening the area chip closes the sprint picker (one at a time).
  fireEvent.click(chip(rows()[0], "Area"));
  expect(within(rows()[0]).queryByRole("combobox", { name: t("chat.createIteration") })).toBeNull();
  within(rows()[0]).getByRole("combobox", { name: t("chat.createArea") });
  expect(chip(rows()[1], "Sprint").textContent).toContain(t("chat.noSprint"));
});

test("unusual hierarchy: the row shows a warning but creating isn't blocked", async () => {
  const { onCreate } = renderBatch({ raws: [{ ...B, parentId: 41, unusualParentType: "Test Case" }, A] });
  within(rows()[0]).getByText(fill(t("chat.unusualHierarchy"), { type: "Task", parent: "Test Case" }));
  expect(within(rows()[1]).queryByText(/Unusual hierarchy/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: fill(t("chat.createN"), { n: 2 }) }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(2));
  expect(onCreate.mock.calls[0][0]).toMatchObject({ parentId: 41, title: B.title });
});

test("K4: the title is edited in place (a real text field); Edit details opens description and AC (only if the suggestion has AC)", () => {
  renderBatch({ raws: [A, C] });
  const row = rows()[0];
  fireEvent.input(titleBox(row), { target: { value: "New title" } });
  expect(titleBox(row).value).toBe("New title");
  // K5: several rows show the summary in the footer; a single row keeps the hint (below).
  screen.getByText(fill(t("chat.createSum"), { n: 2 }));
  const edit = editButton("New title");
  expect(edit.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(edit);
  expect(edit.getAttribute("aria-expanded")).toBe("true");
  expect((within(row).getByLabelText(t("chat.createDescriptionLabel")) as HTMLTextAreaElement).value).toBe(A.description);
  expect(within(row).queryByLabelText(t("chat.createAcceptanceLabel"))).toBeNull();
  fireEvent.click(editButton(C.title));
  within(rows()[1]).getByLabelText(t("chat.createAcceptanceLabel"));
});

test("iteration is chosen in OptionPicker with the current sprint first", async () => {
  renderBatch();
  fireEvent.click(chip(rows()[0], "Sprint"));
  const box = within(rows()[0]).getByRole("combobox", { name: t("chat.createIteration") });
  await waitFor(() => {
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(within(screen.getByRole("listbox")).getAllByRole("option")[0].textContent).toBe("Proj\\Sprint 5");
  });
  fireEvent.mouseDown(within(screen.getByRole("listbox")).getByRole("option", { name: "Proj\\Sprint 6" }));
  // The picker closes and the chip shows the choice.
  expect(within(rows()[0]).queryByRole("combobox")).toBeNull();
  within(rows()[0]).getByText("Proj\\Sprint 6");
});

test("when loadPaths gives null, free text and the known paths remain", async () => {
  const loadPaths = vi.fn(async () => null);
  renderBatch({ loadPaths, knownPaths: { iteration: ["Proj\\Known"], area: [] } });
  fireEvent.click(chip(rows()[0], "Sprint"));
  await waitFor(() => expect(loadPaths).toHaveBeenCalledTimes(2));
  const box = within(rows()[0]).getByRole("combobox", { name: t("chat.createIteration") });
  fireEvent.keyDown(box, { key: "ArrowDown" });
  within(screen.getByRole("listbox")).getByRole("option", { name: "Proj\\Known" });
  fireEvent.input(box, { target: { value: "Proj\\Free" } });
  fireEvent.keyDown(box, { key: "Enter" });
  within(rows()[0]).getByText("Proj\\Free");
});

test("a path that isn't in the tree gets the warning 'Not in the project'", async () => {
  renderBatch({ raws: [{ ...A, iterationPath: "Proj\\MadeUp" }] });
  fireEvent.click(chip(rows()[0], "Sprint"));
  await within(rows()[0]).findByText(t("chat.pathMissing"));
  // Without read paths nothing is warned (we don't know).
  renderBatch({ raws: [{ ...A, iterationPath: "Proj\\MadeUp" }], loadPaths: async () => null });
  expect(screen.getAllByText(t("chat.pathMissing"), { exact: false }).length).toBeGreaterThan(0);
});

test("one suggestion: no 'For all' menu, no checkbox, the button is called Create", () => {
  renderBatch({ raws: [A] });
  screen.getByText(t("chat.titleHint"));
  expect(screen.queryByText(t("chat.forAll"))).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  screen.getByRole("button", { name: t("chat.create") });
  screen.getByRole("button", { name: t("chat.reject") });
});

test("several suggestions: a heading with the count and the button Create N", () => {
  renderBatch({ raws: [A, B, C] });
  screen.getByText("3 new work items");
  expect(screen.getByRole("heading").textContent).toBe("AI suggestion · 3 new work items");
  screen.getByRole("button", { name: "Create 3" });
  screen.getByRole("button", { name: t("chat.rejectAll") });
});

test("the model's text renders as text, never as HTML", () => {
  const { container } = renderBatch({ raws: [{ type: "Task", title: '<img src=x onerror="alert(1)">', description: "<b>bold</b>" }] });
  expect(container.querySelector("img[src='x']")).toBeNull();
  expect(container.querySelector("b")).toBeNull();
  screen.getByDisplayValue('<img src=x onerror="alert(1)">');
});

test("markdown in description and AC: read mode shows the first line without markers; editing shows the text formatted as it's written", () => {
  const md = { type: "User Story", title: "Sign in", description: "- **Goal**: faster\n- one", acceptanceCriteria: "1. Errors give *errors*" };
  const { container } = renderBatch({ raws: [md] });
  const row = rows()[0];
  within(row).getByText("Goal: faster");
  expect(row.textContent).not.toContain("**");
  fireEvent.click(editButton("Sign in"));
  const previews = [...container.querySelectorAll(".batch-edit-fields .proposal-rich")];
  expect(previews).toHaveLength(2);
  expect([...previews[0]!.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Goal: faster", "one"]);
  expect(previews[0]!.querySelector("strong")?.textContent).toBe("Goal");
  expect(previews[1]!.querySelector("ol em")?.textContent).toBe("errors");
  // The preview follows the editing.
  fireEvent.input(within(row).getByLabelText(t("chat.createDescriptionLabel")), { target: { value: "New **paragraph**" } });
  expect(container.querySelector(".batch-edit-fields .proposal-rich strong")?.textContent).toBe("paragraph");
});

// --- selection, shared values and creating ---

const createAll = () => screen.getByRole("button", { name: /^Create \d+$/ });

test("checkboxes; Create N is recounted; Create is disabled at 0 or a too long title", () => {
  renderBatch({ raws: [A, B, C] });
  fireEvent.click(screen.getByRole("checkbox", { name: `Task ${B.title}` }));
  expect(createAll().textContent).toBe("Create 2");
  fireEvent.click(screen.getByRole("checkbox", { name: `Task ${A.title}` }));
  fireEvent.click(screen.getByRole("checkbox", { name: `User Story ${C.title}` }));
  expect((createAll() as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: `Task ${A.title}` }));
  fireEvent.input(titleBox(rows()[0]), { target: { value: "x".repeat(256) } });
  expect((createAll() as HTMLButtonElement).disabled).toBe(true);
  within(rows()[0]).getByText(t("chat.createTitleTooLong"));
  fireEvent.input(titleBox(rows()[0]), { target: { value: "  " } });
  expect((createAll() as HTMLButtonElement).disabled).toBe(true);
});

test("K3: 'For all: Sprint' in the header sets the sprint on every row; a row changed afterwards is marked Differs", async () => {
  renderBatch({ raws: [A, B, C] });
  const menu = screen.getByRole("button", { name: `${t("chat.forAll")} ${t("chat.createIteration")}` });
  expect(menu.closest(".proposal-head")).not.toBeNull();
  fireEvent.click(menu);
  const box = screen.getByRole("combobox", { name: `${t("chat.forAll")} ${t("chat.createIteration")}` });
  await waitFor(() => expect(document.activeElement).toBe(box));
  await waitFor(() => {
    fireEvent.keyDown(box, { key: "ArrowDown" });
    within(screen.getByRole("listbox")).getByRole("option", { name: "Proj\\Sprint 6" });
  });
  fireEvent.mouseDown(within(screen.getByRole("listbox")).getByRole("option", { name: "Proj\\Sprint 6" }));
  // The menu closes; every row has the sprint.
  expect(screen.queryByRole("combobox")).toBeNull();
  for (const row of rows()) within(row).getByText("Proj\\Sprint 6");
  expect(screen.queryByText(t("chat.differs"))).toBeNull();
  // A row changed on its own differs from the shared value.
  fireEvent.click(chip(rows()[2], "Sprint"));
  const own = within(rows()[2]).getByRole("combobox", { name: t("chat.createIteration") });
  fireEvent.input(own, { target: { value: "Proj\\Sprint 5" } });
  fireEvent.keyDown(own, { key: "Enter" });
  within(rows()[2]).getByText(t("chat.differs"));
  expect(within(rows()[0]).queryByText(t("chat.differs"))).toBeNull();
  // No "Set for selected" selects remain.
  expect(screen.queryByRole("group", { name: "Set for selected" })).toBeNull();
});

test("creates one at a time in row order; Creating… then #id as a link; the counter '2 of 3 done', then '✓ Created … and …' (X5)", async () => {
  const order: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  let next = 100;
  const onCreate = vi.fn(async (p: CreateProposal) => {
    order.push(p.title);
    if (p.title === C.title) await gate;
    return { id: next++, title: p.title, type: p.type, state: "New" };
  });
  const onCreated = vi.fn();
  renderBatch({ raws: [A, B, C], onCreate, onCreated });
  fireEvent.click(createAll());
  // K5: a 6px bar and "Creating… 2 of 3 · don't close the tab" while it runs.
  await screen.findByText(fill(t("chat.creatingN"), { done: 2, total: 3 }));
  const bar = screen.getByRole("progressbar");
  expect([bar.getAttribute("aria-valuenow"), bar.getAttribute("aria-valuemax")]).toEqual(["2", "3"]);
  within(rows()[2]).getByText(t("chat.creating"));
  expect(order).toEqual([A.title, B.title, C.title]);
  release();
  await findCreated([100, 101, 102]);
  const link = within(rows()[0]).getByRole("link");
  expect(link.getAttribute("href")).toBe("https://ado/100");
  expect(link.textContent).toContain("#100");
  expect(onCreated).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole("button", { name: /^Create/ })).toBeNull();
});

test("an error gives ✗ with text on the row; the footer's Retry failed creates only the failed rows", async () => {
  let fail = true;
  let next = 100;
  const onCreate = vi.fn(async (p: CreateProposal) => {
    if (p.title === B.title && fail) throw new Error("ADO responded 400");
    return { id: next++, title: p.title, type: p.type, state: "New" };
  });
  renderBatch({ raws: [A, B], onCreate });
  fireEvent.click(createAll());
  await within(rows()[1]).findByText(/ADO responded 400/);
  screen.getByText("1 of 2 done");
  expect(screen.queryByRole("button", { name: "Create 1" })).toBeNull();
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: t("chat.retryFailed") }));
  await findCreated([100, 101]);
  expect(onCreate.mock.calls.map((c) => (c[0] as CreateProposal).title)).toEqual([A.title, B.title, B.title]);
});

test("a double click on Create gives one call per row", async () => {
  const { onCreate } = renderBatch();
  const button = createAll();
  fireEvent.click(button);
  fireEvent.click(button);
  await findCreated([100, 101]);
  expect(onCreate).toHaveBeenCalledTimes(2);
});

test("onRunning(true) during the run and onRunning(false) afterwards", async () => {
  const onRunning = vi.fn();
  renderBatch({ onRunning });
  fireEvent.click(createAll());
  expect(onRunning).toHaveBeenCalledWith(true);
  await findCreated([100, 101]);
  expect(onRunning).toHaveBeenLastCalledWith(false);
});

test("Discard all collapses the card to one row", () => {
  const { onCreate } = renderBatch();
  fireEvent.click(screen.getByRole("button", { name: t("chat.rejectAll") }));
  screen.getByText(t("chat.batchRejected"));
  expect(rows()).toHaveLength(0);
  expect(onCreate).not.toHaveBeenCalled();
});

test("a may-have-been-created error calls onMaybeCreated(title)", async () => {
  const onMaybeCreated = vi.fn();
  const err = new MaybeCreatedError("may have been created");
  renderBatch({ raws: [A], onCreate: vi.fn(async () => Promise.reject(err)), onMaybeCreated });
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await waitFor(() => expect(onMaybeCreated).toHaveBeenCalledWith(A.title));
});

test("an emptied iteration, description and AC aren't sent; the title is trimmed", async () => {
  const { onCreate } = renderBatch({ raws: [{ ...C, iterationPath: "Proj\\Sprint 5", description: "d" }] });
  fireEvent.click(editButton(C.title));
  const row = rows()[0];
  fireEvent.input(titleBox(row), { target: { value: "  New  " } });
  fireEvent.input(within(row).getByLabelText(t("chat.createDescriptionLabel")), { target: { value: " " } });
  fireEvent.input(within(row).getByLabelText(t("chat.createAcceptanceLabel")), { target: { value: "" } });
  fireEvent.click(chip(row, "Sprint"));
  const box = within(row).getByRole("combobox", { name: t("chat.createIteration") });
  fireEvent.input(box, { target: { value: "" } });
  fireEvent.keyDown(box, { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  await waitFor(() => expect(onCreate).toHaveBeenCalled());
  const sent = onCreate.mock.calls[0][0] as CreateProposal;
  expect(sent.title).toBe("New");
  expect(sent).not.toHaveProperty("description");
  expect(sent).not.toHaveProperty("acceptanceCriteria");
  expect(sent).not.toHaveProperty("iterationPath");
});

test("suggestions that come later in the same answer are added as preselected rows", () => {
  const { props, rerender } = renderBatch({ raws: [A] });
  screen.getByRole("button", { name: t("chat.create") });
  rerender(<CreateBatchCard {...props} raws={[A, B]} />);
  expect(rows()).toHaveLength(2);
  expect(createAll().textContent).toBe("Create 2");
});

// --- Final review ---

test("a made-up path is warned already in read mode", async () => {
  renderBatch({ raws: [{ ...A, iterationPath: "Proj\\Sprint 99" }] });
  await within(rows()[0]).findByText(t("chat.pathMissing"), { exact: false });
});

test("rows that come in during a run can be created afterwards; created ones aren't created again", async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  let next = 100;
  const onCreate = vi.fn(async (p: CreateProposal) => {
    if (p.title === A.title) await gate;
    return { id: next++, title: p.title, type: p.type, state: "New" };
  });
  const { props, rerender } = renderBatch({ raws: [A], onCreate });
  fireEvent.click(screen.getByRole("button", { name: t("chat.create") }));
  rerender(<CreateBatchCard {...props} raws={[A, B]} />);
  release();
  await findCreated([100]);
  fireEvent.click(await screen.findByRole("button", { name: "Create 1" }));
  await findCreated([100, 101]);
  expect(onCreate.mock.calls.map((c) => (c[0] as CreateProposal).title)).toEqual([A.title, B.title]);
});

test("an unchecked row can be created after the run", async () => {
  const { onCreate } = renderBatch({ raws: [A, B] });
  fireEvent.click(screen.getByRole("checkbox", { name: `Task ${B.title}` }));
  fireEvent.click(createAll());
  await findCreated([100]);
  fireEvent.click(screen.getByRole("checkbox", { name: `Task ${B.title}` }));
  fireEvent.click(await screen.findByRole("button", { name: "Create 1" }));
  await findCreated([100, 101]);
  expect(onCreate).toHaveBeenCalledTimes(2);
});

test("For all can empty the sprint to the project default", async () => {
  renderBatch({ raws: [A, { ...B, iterationPath: "Proj\\Sprint 6" }] });
  fireEvent.click(screen.getByRole("button", { name: `${t("chat.forAll")} ${t("chat.createIteration")}` }));
  const box = screen.getByRole("combobox", { name: `${t("chat.forAll")} ${t("chat.createIteration")}` }) as HTMLInputElement;
  expect(box.value).toBe("");
  await waitFor(() => {
    fireEvent.keyDown(box, { key: "ArrowDown" });
    within(screen.getByRole("listbox")).getByRole("option", { name: t("chat.pathDefault") });
  });
  fireEvent.mouseDown(within(screen.getByRole("listbox")).getByRole("option", { name: t("chat.pathDefault") }));
  expect(within(rows()[0]).queryByText("Proj\\Sprint 5")).toBeNull();
  expect(within(rows()[1]).queryByText("Proj\\Sprint 6")).toBeNull();
  for (const row of rows()) expect(chip(row, "Sprint").textContent).toContain(t("chat.noSprint"));
});

// --- K5: many new work items as a tree ---

const under = (parentId: number, title: string, areaPath = "Proj\\Team A"): CreateProposal => ({ type: "Task", title, parentId, areaPath });
const TREE_ROWS = [under(49, "Apple Pay"), under(50, "Google Pay"), under(49, "Card fallback"), under(50, "Declined wallet")];
const fold = (id: number) => screen.getByRole("button", { name: fill(t("chat.groupToggle"), { id }) });
const parentBox = (id: number) => screen.getByRole("checkbox", { name: fill(t("chat.groupPick"), { id }) }) as HTMLInputElement;
const titles = () => rows().map((r) => titleBox(r).value);

test("K5: rows under different parents form a tree; the first parent is expanded, the rest collapsed", () => {
  renderBatch({ raws: TREE_ROWS });
  expect(fold(49).getAttribute("aria-expanded")).toBe("true");
  expect(fold(50).getAttribute("aria-expanded")).toBe("false");
  // The group shows its parent and the number of rows; only the open group's rows are in the list.
  expect(titles()).toEqual(["Apple Pay", "Card fallback"]);
  fireEvent.click(fold(50));
  expect(fold(50).getAttribute("aria-expanded")).toBe("true");
  expect(titles()).toEqual(["Apple Pay", "Card fallback", "Google Pay", "Declined wallet"]);
  fireEvent.click(fold(49));
  expect(titles()).toEqual(["Google Pay", "Declined wallet"]);
  // Collapsed rows are still part of the suggestion.
  expect(createAll().textContent).toBe("Create 4");
});

test("K5: no tree when the rows share one parent, or some rows have none", () => {
  renderBatch({ raws: [under(49, "a"), under(49, "b")] });
  expect(screen.queryByRole("button", { name: fill(t("chat.groupToggle"), { id: 49 }) })).toBeNull();
  screen.getByText(`${fill(t("chat.createSumUnder"), { n: 2, id: 49 })}${fill(t("chat.createSumArea"), { area: "Team A" })}`);
});

test("K5: unticking a parent unticks its children (and ticking ticks them again)", () => {
  renderBatch({ raws: TREE_ROWS });
  fireEvent.click(fold(50));
  fireEvent.click(parentBox(49));
  expect(parentBox(49).checked).toBe(false);
  expect(rows().map((r) => (within(r).getByRole("checkbox") as HTMLInputElement).checked)).toEqual([false, false, true, true]);
  expect(createAll().textContent).toBe("Create 2");
  fireEvent.click(within(rows()[2]).getByRole("checkbox"));
  expect(parentBox(50).checked).toBe(false);
  fireEvent.click(parentBox(49));
  expect(createAll().textContent).toBe("Create 3");
});

test("K5: Select all and None in the header; the footer's summary is recounted", () => {
  renderBatch({ raws: TREE_ROWS });
  screen.getByText(`${fill(t("chat.createSum"), { n: 4 })}${fill(t("chat.createSumArea"), { area: "Team A" })}`);
  fireEvent.click(screen.getByRole("button", { name: t("chat.selectNone") }));
  expect((createAll() as HTMLButtonElement).disabled).toBe(true);
  expect(parentBox(49).checked).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: t("chat.selectAll") }));
  expect(createAll().textContent).toBe("Create 4");
  expect(parentBox(50).checked).toBe(true);
});

test("K5: rows are created in the order shown; a group with a failed row opens; done with many is a count", async () => {
  let fail = true;
  let next = 60;
  const onCreate = vi.fn(async (p: CreateProposal) => {
    if (p.title === "Declined wallet" && fail) throw new Error("TF401320");
    return { id: next++, title: p.title, type: p.type, state: "New" };
  });
  const many = [...TREE_ROWS, under(49, "Report")];
  renderBatch({ raws: many, onCreate });
  fireEvent.click(createAll());
  await screen.findByRole("button", { name: t("chat.retryFailed") });
  expect(onCreate.mock.calls.map((c) => (c[0] as CreateProposal).title)).toEqual(["Apple Pay", "Card fallback", "Report", "Google Pay", "Declined wallet"]);
  // #50's group was collapsed: it opens so the failed row and its reason show.
  expect(fold(50).getAttribute("aria-expanded")).toBe("true");
  const failed = screen.getByText(/TF401320/).closest(".batch-row") as HTMLElement;
  expect(titleBox(failed).value).toBe("Declined wallet");
  expect(failed.closest(".batch-group")?.contains(fold(50))).toBe(true);
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: t("chat.retryFailed") }));
  await waitFor(() =>
    expect(document.querySelector(".batch-progress")?.textContent).toBe(`${t("chat.created")} ${fill(t("chat.createSum"), { n: 5 })}`),
  );
});
