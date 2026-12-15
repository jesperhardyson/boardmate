import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { ProjectContextTab, CONTEXT_EXAMPLES, INSIGHTS_CONTEXT_CHARS } from "./ProjectContextTab";

const textbox = () => screen.getByRole("textbox", { name: /instructions for the assistant/i }) as HTMLTextAreaElement;

test("the textarea is prefilled with initialText", () => {
  render(<ProjectContextTab initialText="existing context" onSave={vi.fn()} />);
  expect(textbox().value).toBe("existing context");
});

test("header with heading and intro: what it is, who it applies to and no secrets", () => {
  render(<ProjectContextTab initialText="" onSave={vi.fn()} />);
  screen.getByRole("heading", { level: 2, name: "Project context" });
  screen.getByText(/the assistant always reads/i);
  screen.getByText(/applies to everyone in\s+the project/i);
  screen.getByText(/don't write passwords, keys or personal data/i);
});

test("the What can you write? help section shows example categories with one example each", () => {
  render(<ProjectContextTab initialText="" onSave={vi.fn()} />);
  screen.getByRole("heading", { level: 3, name: "What can you write?" });
  expect(CONTEXT_EXAMPLES.length).toBeGreaterThanOrEqual(5);
  for (const ex of CONTEXT_EXAMPLES) {
    screen.getByText(ex.title);
    screen.getByText(ex.example);
    screen.getByRole("button", { name: `Add ${ex.title}` });
  }
});

test("Add in an empty field inserts the template and marks unsaved changes", () => {
  render(<ProjectContextTab initialText="" onSave={vi.fn()} />);
  const ex = CONTEXT_EXAMPLES[0];
  expect(screen.queryByText(/unsaved changes/i)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: `Add ${ex.title}` }));
  expect(textbox().value).toBe(ex.template);
  screen.getByText(/unsaved changes/i);
});

test("Add never overwrites existing text: the block goes after a blank line", () => {
  render(<ProjectContextTab initialText="Existing rule." onSave={vi.fn()} />);
  const ta = textbox();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  const ex = CONTEXT_EXAMPLES[1];
  fireEvent.click(screen.getByRole("button", { name: `Add ${ex.title}` }));
  expect(textbox().value).toBe(`Existing rule.\n\n${ex.template}`);
});

test("Add inserts at the caret, with blank lines around the block", () => {
  render(<ProjectContextTab initialText={"First.\nLast."} onSave={vi.fn()} />);
  const ta = textbox();
  ta.setSelectionRange(7, 7); // after "First.\n"
  const ex = CONTEXT_EXAMPLES[2];
  fireEvent.click(screen.getByRole("button", { name: `Add ${ex.title}` }));
  expect(textbox().value).toBe(`First.\n\n${ex.template}\n\nLast.`);
});

test("the character counter shows the number of characters", () => {
  render(<ProjectContextTab initialText="abc" onSave={vi.fn()} />);
  screen.getByText("3 characters");
  fireEvent.input(textbox(), { target: { value: "abcde" } });
  screen.getByText("5 characters");
});

test("near the quality check's limit a warning shows, not otherwise", () => {
  render(<ProjectContextTab initialText="short" onSave={vi.fn()} />);
  expect(screen.queryByText(/only reads the first/i)).toBeNull();
  fireEvent.input(textbox(), { target: { value: "x".repeat(INSIGHTS_CONTEXT_CHARS - 100) } });
  screen.getByText(/only reads the first 6,000 characters/i);
});

test("empty state (nothing saved) shows that no context is saved", () => {
  render(<ProjectContextTab initialText="" onSave={vi.fn()} />);
  screen.getByText(/no project context saved yet/i);
});

test("existing saved context shows that context is saved", () => {
  render(<ProjectContextTab initialText="already saved" onSave={vi.fn()} />);
  screen.getByText(/^context saved/i);
  expect(screen.queryByText(/no project context saved yet/i)).toBeNull();
});

test("typing without saving does NOT change the saved status but shows unsaved changes", () => {
  render(<ProjectContextTab initialText="" onSave={vi.fn()} />);
  fireEvent.input(textbox(), { target: { value: "new text, unsaved" } });
  screen.getByText(/no project context saved yet/i);
  screen.getByText(/unsaved changes/i);
});

test("going back to the saved text removes the unsaved changes marker", () => {
  render(<ProjectContextTab initialText="a" onSave={vi.fn()} />);
  fireEvent.input(textbox(), { target: { value: "ab" } });
  screen.getByText(/unsaved changes/i);
  fireEvent.input(textbox(), { target: { value: "a" } });
  expect(screen.queryByText(/unsaved changes/i)).toBeNull();
});

test("the status updates to saved right after a successful save", async () => {
  const onSave = vi.fn(async () => {});
  render(<ProjectContextTab initialText="" onSave={onSave} />);
  fireEvent.input(textbox(), { target: { value: "new text" } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith("new text"));
  await screen.findByText(/^context saved/i);
  expect(screen.queryByText(/unsaved changes/i)).toBeNull();
});

test("Save shows Saving… then Saved ✓", async () => {
  const onSave = vi.fn(async () => {});
  render(<ProjectContextTab initialText="" onSave={onSave} />);
  fireEvent.input(textbox(), { target: { value: "new text" } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith("new text"));
  await screen.findByText("Saved ✓");
});

test("a change after a save no longer shows Saved ✓", async () => {
  render(<ProjectContextTab initialText="" onSave={vi.fn(async () => {})} />);
  fireEvent.input(textbox(), { target: { value: "one" } });
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText("Saved ✓");
  fireEvent.input(textbox(), { target: { value: "one two" } });
  expect(screen.queryByText("Saved ✓")).toBeNull();
  screen.getByText(/unsaved changes/i);
});

test("a save error is surfaced", async () => {
  const onSave = vi.fn(async () => {
    throw new Error("Extension Data refused");
  });
  render(<ProjectContextTab initialText="" onSave={onSave} />);
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText(/Couldn't save: Extension Data refused/);
});
