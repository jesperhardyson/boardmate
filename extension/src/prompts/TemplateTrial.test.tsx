import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import type { SseChunk } from "@boardmate/shared";
import { TemplateTrial, type TemplateTrialProps } from "./TemplateTrial";
import type { StoredPromptTemplate } from "./template-store";

const draft: StoredPromptTemplate = { id: "trial-run", feature: "description", title: "T", description: "", system: "Start from {{title}} and {{description}}.", target: "System.Description" };
const recent = [
  { id: 3, title: "Filter the work item list", type: "User Story", state: "New" },
  { id: 31, title: "Hello", type: "Task", state: "Active" },
];

async function* stream(chunks: SseChunk[]) {
  for (const c of chunks) yield c;
}

function renderTrial(over: Partial<TemplateTrialProps> = {}) {
  const onPreview = vi.fn(async () => ({ system: "SYS", user: "title: Filter the work item list", chars: 40, approxTokens: 10 }));
  const onPreviewRun = vi.fn(() => stream([{ type: "delta", text: "• Test cases are missing." } as SseChunk, { type: "done" } as SseChunk]));
  const suggestWorkItems = vi.fn(async () => [{ id: 41, title: "Resource management", type: "Test Case", state: "New" }]);
  render(
    <TemplateTrial
      draft={draft}
      dirty
      context="We are team Tailspin."
      ops={{ onPreview, onPreviewRun, suggestWorkItems, recentWorkItems: async () => recent }}
      {...over}
    />,
  );
  return { onPreview, onPreviewRun, suggestWorkItems };
}

test("the most recent work items show before anything is typed; Run is disabled until a work item is chosen", async () => {
  renderTrial();
  const run = screen.getByRole("button", { name: "Run" }) as HTMLButtonElement;
  expect(run.disabled).toBe(true);
  const combo = screen.getByRole("combobox", { name: "Work item to run on" });
  fireEvent.focus(combo);
  await screen.findByText("Recent in the project · type to search");
  await screen.findByRole("option", { name: /#3 Filter the work item list/ });
  fireEvent.click(screen.getByRole("option", { name: /#31 Hello/ }));
  expect((combo as HTMLInputElement).value).toBe("#31 Hello");
  expect(run.disabled).toBe(false);
});

test("the search uses the chat's # search; the keys choose", async () => {
  const { suggestWorkItems } = renderTrial();
  const combo = screen.getByRole("combobox", { name: "Work item to run on" });
  fireEvent.focus(combo);
  fireEvent.input(combo, { target: { value: "#resource" } });
  await screen.findByRole("option", { name: /#41 Resource management/ });
  expect(suggestWorkItems).toHaveBeenCalledWith("resource");
  await waitFor(() => expect(combo.getAttribute("aria-activedescendant")).toBeTruthy());
  fireEvent.keyDown(combo, { key: "Enter" });
  expect((combo as HTMLInputElement).value).toBe("#41 Resource management");
});

test("the result shows in order project context, instruction (unsaved) and input, then an AI-labeled result card that saves nothing", async () => {
  const { onPreview, onPreviewRun } = renderTrial();
  const combo = screen.getByRole("combobox", { name: "Work item to run on" });
  fireEvent.focus(combo);
  fireEvent.click(await screen.findByRole("option", { name: /#3 Filter/ }));
  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  await screen.findByText("• Test cases are missing.");
  expect(onPreview).toHaveBeenCalledWith(draft, 3);
  expect(onPreviewRun).toHaveBeenCalledWith(draft, 3, expect.any(AbortSignal));
  const text = document.body.textContent!;
  const order = ["1. Project context", "2. Instruction and example", "3. Input from #3", "Result · nothing is saved"].map((s) => text.indexOf(s));
  expect(order.every((i) => i >= 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  screen.getByText("21 characters");
  screen.getByText("unsaved version");
  screen.getByText("2 variables");
  screen.getByText("AI-generated");
  screen.getByText(/may contain errors/);
  // The response renders like a suggestion card (S6b): the label says nothing is saved.
  const card = screen.getByText("• Test cases are missing.").closest(".td-answer") as HTMLElement;
  expect(card.textContent).toContain("Result · nothing is saved");
});

test("the result shows the template that was trial run, not later changes in the draft; the most recent are fetched on focus", async () => {
  const recentWorkItems = vi.fn(async () => recent);
  const o = { onPreview: vi.fn(async () => ({ system: "S", user: "U", chars: 1, approxTokens: 1 })), onPreviewRun: vi.fn(() => stream([])), suggestWorkItems: async () => [], recentWorkItems };
  const { rerender } = render(<TemplateTrial draft={draft} dirty={false} context="" ops={o} />);
  expect(recentWorkItems).not.toHaveBeenCalled();
  fireEvent.focus(screen.getByRole("combobox", { name: "Work item to run on" }));
  fireEvent.click(await screen.findByRole("option", { name: /#3 Filter/ }));
  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  await screen.findByText(/Start from/);
  rerender(<TemplateTrial draft={{ ...draft, system: "Completely new text" }} dirty context="" ops={o} />);
  screen.getByText(/Start from/);
  expect(screen.queryByText("Completely new text")).toBeNull();
  expect(screen.queryByText("unsaved version")).toBeNull();
});

test("without a draft (name or instruction missing) trial run isn't possible; an error is shown", async () => {
  const { unmount } = render(
    <TemplateTrial draft={null} dirty context="" ops={{ onPreview: vi.fn(), onPreviewRun: vi.fn(), suggestWorkItems: async () => [], recentWorkItems: async () => [] }} />,
  );
  screen.getByText("Fill in a name and an instruction first.");
  unmount();
  renderTrial({
    ops: {
      onPreview: vi.fn(async () => Promise.reject(new Error("the work item isn't in the project"))),
      onPreviewRun: vi.fn(),
      suggestWorkItems: async () => [],
      recentWorkItems: async () => recent,
    },
  });
  const combo = screen.getByRole("combobox", { name: "Work item to run on" });
  fireEvent.focus(combo);
  fireEvent.click(await screen.findByRole("option", { name: /#3 Filter/ }));
  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  await waitFor(() => screen.getByText(/the work item isn't in the project/));
});
