import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import type { TypePair, SseChunk, CreateChildrenResponse, ChildSuggestion } from "@boardmate/shared";
import { ChildGenerator, type ChildGeneratorProps } from "./ChildGenerator";
import { fill, t } from "../i18n/en-childgen";

const pair: TypePair = { parentType: "User Story", childType: "Task", relation: "parent-child" };

const base: ChildGeneratorProps = {
  projectId: "p1",
  parentId: 1,
  parentType: "User Story",
  typePairs: [pair],
  generate: async function* (): AsyncIterable<SseChunk> {
    yield { type: "done" };
  },
  create: async () => ({ results: [] }),
};

/** The footer with counter, Create button, validation and confirmation. */
const foot = () => document.querySelector(".cg-foot") as HTMLElement;
// The type names are the process's own (custom ones too): no English plural, "items" after the count instead.
const createButton = (n: number, type = "Task") =>
  screen.getByRole("button", { name: n === 1 ? `Create 1 ${type}` : `Create ${n} ${type} items` }) as HTMLButtonElement;
const confirmText = (n: number, type = "Task") =>
  `Creates ${n === 1 ? `1 ${type}` : `${n} ${type} items`} under this work item. This can't be undone automatically.`;

test("an empty typePairs list shows explanatory text, no type chips", () => {
  render(<ChildGenerator {...base} typePairs={[]} />);
  expect(screen.getByText(t("childgen.noTypePairs"))).toBeTruthy();
  // The empty state says where to turn breakdowns on, not just that none are on.
  expect(t("childgen.noTypePairs")).toContain("Project settings");
  expect(screen.queryByRole("radiogroup")).toBeNull();
});

test("the type chips only show child types for the open parent's actual type", () => {
  const mixed: TypePair[] = [
    { parentType: "Feature", childType: "User Story", relation: "parent-child" },
    { parentType: "User Story", childType: "Task", relation: "parent-child" },
    { parentType: "User Story", childType: "Test Case", relation: "tests" },
  ];
  render(<ChildGenerator {...base} parentType="User Story" typePairs={mixed} />);
  const group = screen.getByRole("radiogroup", { name: t("childgen.typeLabel") });
  const names = within(group).getAllByRole("radio").map((r) => (r as HTMLInputElement).value);
  expect(names).toEqual(["Task", "Test Case"]);
  expect(within(group).queryByRole("radio", { name: "User Story" })).toBeNull();
});

test("the type chips are a radio group: the first type is selected and a click selects the type to generate", async () => {
  const pairs: TypePair[] = [
    { parentType: "User Story", childType: "Task", relation: "parent-child" },
    { parentType: "User Story", childType: "Bug", relation: "parent-child" },
  ];
  const generate = vi.fn(async function* (_childType: string): AsyncIterable<SseChunk> {
    yield { type: "done" };
  });
  render(<ChildGenerator {...base} typePairs={pairs} generate={generate} />);
  const task = screen.getByRole("radio", { name: "Task" }) as HTMLInputElement;
  const bug = screen.getByRole("radio", { name: "Bug" }) as HTMLInputElement;
  expect(task.checked).toBe(true);
  expect(bug.checked).toBe(false);
  fireEvent.click(bug);
  expect((screen.getByRole("radio", { name: "Bug" }) as HTMLInputElement).checked).toBe(true);
  expect(bug.closest("label")?.className).toContain("is-on");
  // Without the type's ADO look in the entry: a colored square with the type's first letter.
  expect(bug.closest("label")?.querySelector(".cg-type-icon")?.textContent).toBe("B");
  expect(bug.closest("label")?.querySelector(".cg-type-icon")?.getAttribute("aria-hidden")).toBe("true");
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await waitFor(() => expect(generate).toHaveBeenCalled());
  expect(generate.mock.calls[0]![0]).toBe("Bug");
});

test("the header row: 'Break down work item' with a subtitle and an AI badge that combines labeling and review", () => {
  render(<ChildGenerator {...base} />);
  screen.getByRole("heading", { name: "Break down work item" });
  screen.getByText("Split into tasks or test cases with AI suggestions");
  // The button keeps the verb.
  screen.getByRole("button", { name: "Generate" });
  const badge = screen.getByTestId("ai-badge");
  expect(badge.textContent).toContain("AI suggestion — review before you create");
});

test("no pairs for the parent's type shows explanatory text, even if other pairs exist for the project", () => {
  const onlyOtherParent: TypePair[] = [
    { parentType: "Feature", childType: "User Story", relation: "parent-child" },
  ];
  render(<ChildGenerator {...base} parentType="User Story" typePairs={onlyOtherParent} />);
  expect(screen.getByText(t("childgen.noTypePairs"))).toBeTruthy();
  expect(screen.queryByRole("radiogroup")).toBeNull();
});

test("an error chunk from generate is shown to the user", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "error", message: "the type pair isn't configured for the project" };
  };
  render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByText("the type pair isn't configured for the project");
});

test("a loading indicator shows while generating and disappears when done", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const generate = async function* (): AsyncIterable<SseChunk> {
    await gate;
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  const busy = await screen.findByTestId("childgen-generating");
  // The spinner and "Generating…" are in the settings card.
  expect(busy.closest(".cg-settings")).toBeTruthy();
  expect(busy.textContent).toContain(t("childgen.generating"));
  release();
  await screen.findByDisplayValue("T1");
  // Preact batches state updates asynchronously — the indicator goes off one
  // tick after the suggestions render, so wait for it instead of assuming the same tick.
  await waitFor(() => expect(screen.queryByTestId("childgen-generating")).toBeNull());
});

test("generates and shows editable, prechecked suggestions with the AI label", async () => {
  const generate = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  });
  render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  expect((screen.getAllByRole("checkbox")[0] as HTMLInputElement).checked).toBe(true);
  expect(screen.getByText(t("ai.disclaimer"))).toBeTruthy();
});

test("a description with markdown shows formatted (as it's written); plain text isn't shown twice", async () => {
  const generate = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield {
      type: "suggestions",
      suggestions: [
        { title: "T1", description: "Steps:\n- **one**\n- two <img src=x>" },
        { title: "T2", description: "Just text" },
      ],
    };
    yield { type: "done" };
  });
  const { container } = render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  const previews = container.querySelectorAll(".cg-sug .md-preview");
  expect(previews).toHaveLength(1);
  expect([...previews[0]!.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["one", "two <img src=x>"]);
  expect(previews[0]!.querySelector("strong")?.textContent).toBe("one");
  expect(container.querySelector(".cg-sug img")).toBeNull();
});

test("a markdown description shows once (formatted) until it's clicked; then the text box, back to formatted on blur", async () => {
  const md = "Steps:\n- **one**\n- two";
  const generate = vi.fn(async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: md }] };
    yield { type: "done" };
  });
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => ({ results: [] }));
  const { container } = render(<ChildGenerator {...base} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  // Not the raw text and the formatted version both: only the formatted one.
  expect(screen.queryByRole("textbox", { name: t("childgen.descField") })).toBeNull();
  expect(container.querySelectorAll(".cg-sug .md-preview")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: t("childgen.descField") }));
  const box = screen.getByRole("textbox", { name: t("childgen.descField") }) as HTMLTextAreaElement;
  expect(box.value).toBe(md);
  expect(document.activeElement).toBe(box);
  fireEvent.input(box, { target: { value: "- edited" } });
  // The generator is Preact core (no compat): onBlur listens for blur (the browser fires both blur and focusout).
  fireEvent.blur(box);
  expect(screen.queryByRole("textbox", { name: t("childgen.descField") })).toBeNull();
  expect(container.querySelector(".cg-sug .md-preview li")?.textContent).toBe("edited");
  fireEvent.click(createButton(1));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));
  await waitFor(() => expect(create).toHaveBeenCalledWith("Task", [{ title: "T1", description: "- edited" }]));
});

test("an unchecked suggestion row isn't counted in the footer and is dimmed", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  within(foot()).getByText("1 of 1 selected");
  expect(createButton(1).disabled).toBe(false);
  fireEvent.click(screen.getAllByRole("checkbox")[0]!);
  within(foot()).getByText("0 of 1 selected");
  expect(createButton(0).disabled).toBe(true);
  expect(screen.getByDisplayValue("T1").closest(".cg-sug")?.className).toContain("is-off");
});

test("the row above the suggestions shows the count; Select all / Clear selection toggles all checkboxes", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }, { title: "T2", description: "D2" }] };
    yield { type: "done" };
  };
  render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  screen.getByText(fill(t("childgen.count"), { n: 2 }));
  const boxes = () => screen.getAllByRole("checkbox").map((c) => (c as HTMLInputElement).checked);
  fireEvent.click(screen.getByRole("button", { name: t("childgen.deselectAll") }));
  expect(boxes()).toEqual([false, false]);
  within(foot()).getByText("0 of 2 selected");
  fireEvent.click(screen.getAllByRole("checkbox")[1]!);
  // Not all selected → "Select all" selects the rest.
  fireEvent.click(screen.getByRole("button", { name: t("childgen.selectAll") }));
  expect(boxes()).toEqual([true, true]);
  within(foot()).getByText("2 of 2 selected");
  createButton(2);
});

test("the suggestion card: title and description can be edited and are sent on create", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => ({ results: [] }));
  render(<ChildGenerator {...base} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  const title = await screen.findByDisplayValue("T1");
  expect(title.getAttribute("aria-label")).toBe(t("childgen.titleField"));
  fireEvent.input(title, { target: { value: "New title" } });
  fireEvent.input(screen.getByDisplayValue("D1"), { target: { value: "New description" } });
  expect(screen.getByRole("checkbox", { name: fill(t("childgen.pick"), { title: "New title" }) })).toBeTruthy();
  fireEvent.click(createButton(1));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));
  await waitFor(() => expect(create).toHaveBeenCalledWith("Task", [{ title: "New title", description: "New description" }]));
});

test("Create shows the magnitude in the footer confirmation before create() is called; Cancel in the footer backs out", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  const create = vi.fn(
    async (_childType: string, _items: ChildSuggestion[]): Promise<CreateChildrenResponse> => ({
      results: [{ title: "T1", status: "created", id: 9 }],
    }),
  );
  render(<ChildGenerator {...base} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");

  fireEvent.click(createButton(1));
  expect(create).not.toHaveBeenCalled();
  within(foot()).getByText(confirmText(1));
  fireEvent.click(within(foot()).getByRole("button", { name: t("preview.cancel") }));
  expect(within(foot()).queryByText(confirmText(1))).toBeNull();
  fireEvent.click(createButton(1));

  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(create.mock.calls[0][0]).toBe("Task");
  expect(create.mock.calls[0][1]).toEqual<ChildSuggestion[]>([{ title: "T1", description: "D1" }]);
});

test("a failed create() shows the error message and blocks resending the same batch", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => {
    throw new Error("network error");
  });
  render(<ChildGenerator {...base} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  fireEvent.click(createButton(1));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));

  await screen.findByText("network error");
  expect(createButton(1).disabled).toBe(true);
});

test("create results render per row: ✓ Created with a link to #id in a new tab, ✕ Failed with the error muted", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield {
      type: "suggestions",
      suggestions: [{ title: "T1", description: "D1" }, { title: "T2", description: "D2" }],
    };
    yield { type: "done" };
  };
  const create = vi.fn(
    async (): Promise<CreateChildrenResponse> => ({
      results: [
        { title: "T1", status: "created", id: 9 },
        { title: "T2", status: "failed", error: "error" },
      ],
    }),
  );
  render(
    <ChildGenerator {...base} generate={generate} create={create} workItemUrl={(id) => `https://ado/p/_workitems/edit/${id}`} />,
  );
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  fireEvent.click(createButton(2));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));

  await screen.findByText("T1");
  const ok = screen.getByText("T1").closest(".childgen-result") as HTMLElement;
  expect(ok.textContent).toContain(t("childgen.created"));
  const link = within(ok).getByRole("link", { name: "#9" });
  expect(link.getAttribute("href")).toBe("https://ado/p/_workitems/edit/9");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  const bad = screen.getByText("T2").closest(".childgen-result") as HTMLElement;
  expect(bad.textContent).toContain(t("childgen.failed"));
  expect(within(bad).getByText("error").className).toContain("cg-result-error");
  for (const mark of document.querySelectorAll(".cg-result-mark")) expect(mark.getAttribute("aria-hidden")).toBe("true");
  // The result replaces the suggestions and the footer.
  expect(foot()).toBeNull();
});

test("without a known ADO address #id shows as text, not as a link", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => ({ results: [{ title: "T1", status: "created", id: 9 }] }));
  render(<ChildGenerator {...base} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  fireEvent.click(createButton(1));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));
  await screen.findByText("#9");
  expect(screen.queryByRole("link")).toBeNull();
});

test("a running generation is aborted when the component unmounts (no lingering AI cost)", async () => {
  let captured: AbortSignal | undefined;
  const generate = async function* (_ct: string, _f: string, signal: AbortSignal): AsyncIterable<SseChunk> {
    captured = signal;
    await new Promise(() => {}); // hangs until aborted
    yield { type: "done" };
  };
  const { unmount } = render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await waitFor(() => expect(captured).toBeDefined());
  unmount();
  expect(captured!.aborted).toBe(true);
});

test("a new generation aborts the previous one", async () => {
  const signals: AbortSignal[] = [];
  const generate = async function* (_ct: string, _f: string, signal: AbortSignal): AsyncIterable<SseChunk> {
    signals.push(signal);
    yield { type: "suggestions", suggestions: [{ title: `T${signals.length}`, description: "D" }] };
    yield { type: "done" };
  };
  render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T2");
  expect(signals[0].aborted).toBe(true);
});

test("switching the type chip after generating still creates the suggestions as the type they were generated for", async () => {
  const pairs: TypePair[] = [
    { parentType: "User Story", childType: "Task", relation: "parent-child" },
    { parentType: "User Story", childType: "Bug", relation: "parent-child" },
  ];
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  const create = vi.fn(
    async (_ct: string, _items: ChildSuggestion[]): Promise<CreateChildrenResponse> => ({ results: [] }),
  );
  render(<ChildGenerator {...base} typePairs={pairs} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  fireEvent.click(screen.getByRole("radio", { name: "Bug" }));
  fireEvent.click(createButton(1));
  within(foot()).getByText(confirmText(1));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));
  await waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(create.mock.calls[0][0]).toBe("Task");
});

test("a too long title disables creating and explains why in the footer", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "x".repeat(256), description: "D" }] };
    yield { type: "done" };
  };
  render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  const msg = await screen.findByText(t("childgen.titleTooLong"));
  expect(msg.closest(".cg-foot")).toBeTruthy();
  expect(createButton(1).disabled).toBe(true);
});

test("suggestions and results with the same title each keep their own row (keys don't merge them)", async () => {
  // Preact without preact/debug logs no key warnings: assert what renders instead.
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "Same", description: "D1" }, { title: "Same", description: "D2" }] };
    yield { type: "done" };
  };
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => ({
    results: [
      { title: "Same", status: "created", id: 1 },
      { title: "Same", status: "created", id: 2 },
    ],
  }));
  render(<ChildGenerator {...base} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  expect(await screen.findAllByDisplayValue("Same")).toHaveLength(2);
  screen.getByDisplayValue("D1");
  screen.getByDisplayValue("D2");
  fireEvent.click(createButton(2));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));
  await waitFor(() => expect(screen.getAllByText("Same")).toHaveLength(2));
  // Both created items show, each with its own id.
  screen.getByText("#1");
  screen.getByText("#2");
});

test("a new generation unlocks creating again after an earlier uncertain failure", async () => {
  let call = 0;
  const generate = async function* (): AsyncIterable<SseChunk> {
    call++;
    yield { type: "suggestions", suggestions: [{ title: `T${call}`, description: "D" }] };
    yield { type: "done" };
  };
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => {
    throw new Error("network error");
  });
  render(<ChildGenerator {...base} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  fireEvent.click(createButton(1));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));
  await screen.findByText("network error");
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T2");
  expect(createButton(1).disabled).toBe(false);
});

test("the confirmation closes when the selection changes and nothing is created (all unchecked)", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => ({ results: [] }));
  render(<ChildGenerator {...base} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  fireEvent.click(createButton(1));
  within(foot()).getByText(confirmText(1));
  const box = screen.getAllByRole("checkbox")[0]!;
  box.focus();
  fireEvent.click(box);
  await waitFor(() => expect(within(foot()).queryByText(confirmText(1))).toBeNull());
  // Focus stays on the checkbox, doesn't jump to Create.
  expect(document.activeElement).toBe(box);
  expect(within(foot()).queryByRole("button", { name: t("childgen.confirm") })).toBeNull();
  expect(createButton(0).disabled).toBe(true);
  expect(create).not.toHaveBeenCalled();
});

test("the confirmation closes when a title changes (for example over 255 characters) and the validation shows again", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => ({ results: [] }));
  render(<ChildGenerator {...base} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  const title = await screen.findByDisplayValue("T1");
  fireEvent.click(createButton(1));
  fireEvent.input(title, { target: { value: "x".repeat(256) } });
  await within(foot()).findByText(t("childgen.titleTooLong"));
  expect(within(foot()).queryByText(confirmText(1))).toBeNull();
  expect(createButton(1).disabled).toBe(true);
  expect(create).not.toHaveBeenCalled();
});

// --- existing children, focus buttons and skeleton ---

test("suggestions similar to an existing child are unchecked and marked Similar to #id", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "existing", existing: [{ id: 7, type: "Task", title: "Write tests", state: "New" }] };
    yield {
      type: "suggestions",
      suggestions: [
        { title: "Write tests!", description: "a" },
        { title: "Deploy", description: "b" },
      ],
    };
  };
  render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByRole("button", { name: /Generate/ }));
  const similar = await screen.findByRole("checkbox", { name: fill(t("childgen.pick"), { title: "Write tests!" }) });
  expect((similar as HTMLInputElement).checked).toBe(false);
  expect(screen.getByText(fill(t("childgen.similar"), { id: 7, title: "Write tests" }))).toBeTruthy();
  const other = screen.getByRole("checkbox", { name: fill(t("childgen.pick"), { title: "Deploy" }) });
  expect((other as HTMLInputElement).checked).toBe(true);
});

test("selected focus buttons and the free text are sent together as focus", async () => {
  const generate = vi.fn(async function* (_c: string, _f: string): AsyncIterable<SseChunk> {
    yield { type: "done" };
  });
  render(<ChildGenerator {...base} generate={generate} typeCategories={{ Task: "Microsoft.TaskCategory" }} />);
  const tester = screen.getByRole("button", { name: "Testing" });
  expect(tester.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(tester);
  fireEvent.click(screen.getByRole("button", { name: "Deployment" }));
  expect(tester.getAttribute("aria-pressed")).toBe("true");
  fireEvent.input(screen.getByLabelText(t("childgen.focusLabel")), { target: { value: "the API" } });
  fireEvent.click(screen.getByRole("button", { name: /Generate/ }));
  await waitFor(() => expect(generate).toHaveBeenCalled());
  expect(generate.mock.calls[0][1]).toBe("Testing, Deployment — the API");
});

test("the focus buttons follow the child type's category, not the name; an unknown category gives the general set", () => {
  const pairs: TypePair[] = [
    { parentType: "User Story", childType: "Requirement", relation: "parent-child" },
    { parentType: "User Story", childType: "Unknown", relation: "parent-child" },
  ];
  render(<ChildGenerator {...base} typePairs={pairs} typeCategories={{ Requirement: "Microsoft.RequirementCategory" }} />);
  const group = screen.getByRole("group", { name: t("childgen.focusChips") });
  expect(within(group).getByRole("button", { name: "User flow" })).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Unknown" }));
  expect(within(group).queryByRole("button", { name: "User flow" })).toBeNull();
  expect(within(group).getByRole("button", { name: "Security" })).toBeTruthy();
});

test("switching child type resets the selected focus buttons", () => {
  const pairs: TypePair[] = [
    { parentType: "User Story", childType: "Task", relation: "parent-child" },
    { parentType: "User Story", childType: "Bug", relation: "parent-child" },
  ];
  render(<ChildGenerator {...base} typePairs={pairs} />);
  fireEvent.click(screen.getByRole("button", { name: "Error handling" }));
  expect(screen.getByRole("button", { name: "Error handling" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("radio", { name: "Bug" }));
  expect(screen.getByRole("button", { name: "Error handling" }).getAttribute("aria-pressed")).toBe("false");
});

test("the skeleton shows while generating until the first suggestion arrives", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "status", text: "…" };
    await gate;
    yield { type: "suggestions", suggestions: [{ title: "A", description: "B" }] };
  };
  render(<ChildGenerator {...base} generate={generate} />);
  fireEvent.click(screen.getByRole("button", { name: /Generate/ }));
  await waitFor(() => expect(document.querySelectorAll(".cg-skel")).toHaveLength(3));
  release();
  await screen.findByDisplayValue("A");
  expect(document.querySelectorAll(".cg-skel")).toHaveLength(0);
});

test("the create button and the confirmation name a custom type without pluralizing it", async () => {
  const story: TypePair = { parentType: "Feature", childType: "User Story", relation: "parent-child" };
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }, { title: "T2", description: "D2" }] };
    yield { type: "done" };
  };
  render(<ChildGenerator {...base} parentType="Feature" typePairs={[story]} generate={generate} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  expect(createButton(2, "User Story").textContent).toBe("Create 2 User Story items");
  fireEvent.click(screen.getAllByRole("checkbox")[1]!);
  fireEvent.click(createButton(1, "User Story"));
  within(foot()).getByText("Creates 1 User Story under this work item. This can't be undone automatically.");
});

test("embedded (the sidebar's Break down tab): no heading of its own, the AI label stays; onCreated after a create", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => ({ results: [{ title: "T1", status: "created", id: 9 }] }));
  const onCreated = vi.fn();
  render(<ChildGenerator {...base} embedded generate={generate} create={create} onCreated={onCreated} />);
  expect(screen.queryByRole("heading", { name: "Break down work item" })).toBeNull();
  screen.getByTestId("ai-badge");
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  fireEvent.click(createButton(1));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));
  await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
});

test("onCreated isn't called when every child failed", async () => {
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "T1", description: "D1" }] };
    yield { type: "done" };
  };
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => ({ results: [{ title: "T1", status: "failed", error: "x" }] }));
  const onCreated = vi.fn();
  render(<ChildGenerator {...base} generate={generate} create={create} onCreated={onCreated} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  await screen.findByDisplayValue("T1");
  fireEvent.click(createButton(1));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));
  await screen.findByText(t("childgen.failed"));
  expect(onCreated).not.toHaveBeenCalled();
});

test("T3: a suggested test case with steps gets an 'N steps' toggle with a read-only table; the steps are sent on create", async () => {
  const testPair: TypePair = { parentType: "User Story", childType: "Test Case", relation: "tests" };
  const steps = [
    { action: "Place an order", expected: "Shows Being prepared" },
    { action: "Mark it ready", expected: "" },
  ];
  const generate = async function* (): AsyncIterable<SseChunk> {
    yield { type: "suggestions", suggestions: [{ title: "Push arrives", description: "Purpose", steps }, { title: "No steps", description: "D" }] };
    yield { type: "done" };
  };
  const create = vi.fn(async (): Promise<CreateChildrenResponse> => ({ results: [] }));
  render(<ChildGenerator {...base} typePairs={[testPair]} generate={generate} create={create} />);
  fireEvent.click(screen.getByText(t("childgen.generate")));
  const toggle = await screen.findByRole("button", { name: "2 steps" });
  expect(screen.getAllByRole("button", { name: /steps?$/ })).toHaveLength(1);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  const table = screen.getByRole("table");
  expect(within(table).getByText("Place an order")).toBeTruthy();
  expect(within(table).getByText("Shows Being prepared")).toBeTruthy();
  expect(within(table).getByText("—")).toBeTruthy();
  expect(screen.getByText(t("childgen.stepsNote"))).toBeTruthy();
  fireEvent.click(createButton(2, "Test Case"));
  fireEvent.click(within(foot()).getByRole("button", { name: t("childgen.confirm") }));
  await waitFor(() =>
    expect(create).toHaveBeenCalledWith("Test Case", [
      { title: "Push arrives", description: "Purpose", steps },
      { title: "No steps", description: "D" },
    ]),
  );
});
