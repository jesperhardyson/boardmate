import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/preact";
import { QuestionsView, type QuestionsViewProps } from "./QuestionsView";
import type { SavedQuestion } from "../chat/test-questions";

const day = Date.UTC(2026, 9, 21, 12);

const SAVED: SavedQuestion[] = [
  { question: "What does #123 say?", expectTool: "get_work_item", savedAt: day },
  {
    question: "and who owns it?",
    expectTool: "find_person",
    savedAt: day,
    history: [
      { role: "user", content: "Show #123" },
      { role: "assistant", content: "#123 is a bug about login." },
    ],
  },
  { question: "Run old_tool", expectTool: "old_tool", savedAt: day },
];

function view(over: Partial<QuestionsViewProps> = {}) {
  const props: QuestionsViewProps = {
    questions: SAVED,
    toolNames: ["get_work_item", "find_person", "list_areas"],
    onChange: vi.fn(() => true),
    onClear: vi.fn(() => true),
    onDownload: vi.fn(),
    onClose: vi.fn(),
    now: day,
    ...over,
  };
  render(<QuestionsView {...props} />);
  return props;
}

const exported = (p: QuestionsViewProps) => JSON.parse((p.onDownload as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as string);

test("heading with count, anonymized questions and the note that it's a help, not a guarantee", () => {
  view();
  screen.getByRole("heading", { name: "Test questions (3)" });
  expect((screen.getByRole("textbox", { name: "Question 1" }) as HTMLTextAreaElement).value).toBe("What does #1 say?");
  screen.getByText(/a help, not a guarantee/);
});

test("download: the questions.json format; the history isn't included by default", () => {
  const p = view();
  fireEvent.click(screen.getByRole("button", { name: "Download (JSON)" }));
  expect((p.onDownload as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe("test-questions-2026-10-21.json");
  expect(exported(p)).toEqual([
    { question: "What does #1 say?", expectTool: "get_work_item", note: "real question, saved 2026-10-21" },
    { question: "and who owns it?", expectTool: "find_person", note: "real question, saved 2026-10-21" },
    { question: "Run old_tool", expectTool: "old_tool", note: "real question, saved 2026-10-21" },
  ]);
});

test("the follow-up is flagged; the checkbox includes the history (which is shown) and the warning goes away", () => {
  const p = view();
  const row = screen.getByRole("textbox", { name: "Question 2" }).closest("li")!;
  within(row).getByText(/Sounds like a follow-up/);
  const box = within(row).getByRole("checkbox", { name: "Include the previous question and answer" }) as HTMLInputElement;
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  expect(within(row).queryByText(/Sounds like a follow-up/)).toBeNull();
  within(row).getByText("#1 is a bug about login.");
  fireEvent.click(screen.getByRole("button", { name: "Download (JSON)" }));
  expect(exported(p)[1].history).toEqual([
    { role: "user", content: "Show #1" },
    { role: "assistant", content: "#1 is a bug about login." },
  ]);
});

test("undoing the replacement per question restores the original", () => {
  const p = view();
  const row = screen.getByRole("textbox", { name: "Question 1" }).closest("li")!;
  fireEvent.click(within(row).getByRole("button", { name: "Undo replacement" }));
  expect((within(row).getByRole("textbox") as HTMLTextAreaElement).value).toBe("What does #123 say?");
  expect(within(row).queryByRole("button", { name: "Undo replacement" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Download (JSON)" }));
  expect(exported(p)[0].question).toBe("What does #123 say?");
});

test("edited question and tool are saved and included in the export", () => {
  const p = view();
  fireEvent.input(screen.getByRole("textbox", { name: "Question 1" }), { target: { value: "What does the work item say?" } });
  const select = screen.getAllByRole("combobox", { name: "Expected tool" })[0] as HTMLSelectElement;
  fireEvent.change(select, { target: { value: "list_areas" } });
  const saved = (p.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as SavedQuestion[];
  expect(saved[0]).toMatchObject({ question: "What does the work item say?", expectTool: "list_areas" });
  fireEvent.change(select, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Download (JSON)" }));
  expect(exported(p)[0]).toMatchObject({ question: "What does the work item say?", expectTool: null });
});

test("a change only saves the edited question's text; the others keep the original (undo works next time)", () => {
  const p = view();
  const select = screen.getAllByRole("combobox", { name: "Expected tool" })[1] as HTMLSelectElement;
  fireEvent.change(select, { target: { value: "list_areas" } });
  let saved = (p.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as SavedQuestion[];
  expect(saved.map((q) => q.question)).toEqual(SAVED.map((q) => q.question));
  expect(saved[1].expectTool).toBe("list_areas");
  fireEvent.input(screen.getByRole("textbox", { name: "Question 1" }), { target: { value: "What does #1 say now?" } });
  saved = (p.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as SavedQuestion[];
  expect(saved.map((q) => q.question)).toEqual(["What does #1 say now?", SAVED[1].question, SAVED[2].question]);
  // Undo restores the original in storage too.
  fireEvent.click(within(screen.getByRole("textbox", { name: "Question 1" }).closest("li")!).getByRole("button", { name: "Undo replacement" }));
  saved = (p.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as SavedQuestion[];
  expect(saved[0].question).toBe(SAVED[0].question);
});

test("the question can't be longer than 1,000 characters; rows keep their fields when one is removed", () => {
  view();
  const second = screen.getByRole("textbox", { name: "Question 2" }) as HTMLTextAreaElement;
  expect(second.maxLength).toBe(1000);
  fireEvent.click(screen.getByRole("button", { name: "Remove question 1" }));
  expect(screen.getByRole("textbox", { name: "Question 1" })).toBe(second);
});

test("an unknown saved tool shows as unknown; the list offers the known names", () => {
  view();
  const select = screen.getAllByRole("combobox", { name: "Expected tool" })[2] as HTMLSelectElement;
  expect(select.value).toBe("old_tool");
  expect(within(select).getByRole("option", { name: "old_tool (unknown tool)" })).toBeTruthy();
  expect(within(select).getAllByRole("option").map((o) => (o as HTMLOptionElement).value)).toEqual([
    "",
    "get_work_item",
    "find_person",
    "list_areas",
    "old_tool",
  ]);
});

test("removing a question saves the list without it", () => {
  const p = view();
  fireEvent.click(screen.getByRole("button", { name: "Remove question 1" }));
  expect(screen.queryByDisplayValue("What does #1 say?")).toBeNull();
  screen.getByRole("heading", { name: "Test questions (2)" });
  const saved = (p.onChange as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as SavedQuestion[];
  expect(saved.map((q) => q.question)).toEqual(["and who owns it?", "Run old_tool"]);
});

test("Clear list needs a confirmation; Cancel clears nothing", () => {
  const p = view();
  fireEvent.click(screen.getByRole("button", { name: "Clear list" }));
  expect(p.onClear).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(p.onClear).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Clear list" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, clear the list" }));
  expect(p.onClear).toHaveBeenCalledOnce();
  screen.getByText(/No saved test questions/);
});

test("a save error shows; an empty list has no download; Close", () => {
  const p = view({ onChange: vi.fn(() => false) });
  fireEvent.click(screen.getByRole("button", { name: "Remove question 1" }));
  screen.getByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(p.onClose).toHaveBeenCalled();
});

test("Clear list that fails (blocked storage) says so and keeps the list", () => {
  view({ onClear: vi.fn(() => false) });
  fireEvent.click(screen.getByRole("button", { name: "Clear list" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, clear the list" }));
  screen.getByRole("alert");
  screen.getByRole("heading", { name: "Test questions (3)" });
});

test("empty list: the text and no download button", () => {
  view({ questions: [] });
  screen.getByText(/No saved test questions/);
  expect(screen.queryByRole("button", { name: "Download (JSON)" })).toBeNull();
});
