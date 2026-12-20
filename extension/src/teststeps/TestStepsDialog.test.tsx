import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import type { TestStepsResponse } from "@boardmate/shared/src/dto";
import { parseSteps } from "@boardmate/shared/src/test-steps";
import { t } from "../i18n/en-teststeps";
import { TestStepsDialog, type TestStepsDeps } from "./TestStepsDialog";

const LIVE =
  '<steps id="0" last="4"><compref id="2" ref="61"></compref><step id="3" type="ActionStep"><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;Go to stores&lt;/p&gt;&lt;/div&gt;</parameterizedString><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;&lt;/p&gt;&lt;/div&gt;</parameterizedString><description /></step><step id="4" type="ValidateStep"><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;Select the store @store&lt;/p&gt;&lt;/div&gt;</parameterizedString><parameterizedString isformatted="true">&lt;div&gt;&lt;p&gt;Chosen&lt;/p&gt;&lt;/div&gt;</parameterizedString><description /></step></steps>';

const BASIS = { requirements: [{ id: 52, title: "Notify the customer", criteria: 3 }], siblings: 2, shared: [] };

const WRITE: TestStepsResponse = {
  rev: 7,
  title: "Notification arrives",
  mode: "write",
  base: { last: 0, items: [] },
  suggested: [
    { kind: "step", id: 0, action: "Sign in", expected: "" },
    { kind: "step", id: 0, action: "Place an order", expected: "Shows Being prepared" },
    { kind: "step", id: 0, action: "Mark it ready", expected: "A push arrives" },
  ],
  basis: BASIS,
};

function improve(): TestStepsResponse {
  const base = parseSteps(LIVE)!;
  return {
    rev: 7,
    title: "Pick up an order",
    mode: "improve",
    base,
    suggested: [
      base.items[0],
      { kind: "step", id: 3, action: "Open Choose store", expected: "The list opens" },
      base.items[2],
      { kind: "step", id: 0, action: "Pick up the order", expected: "Picked up" },
    ],
    basis: { ...BASIS, shared: [{ id: 61, title: "Sign in as a customer" }] },
  };
}

function setup(data: TestStepsResponse | Error, over: Partial<TestStepsDeps> & { value?: string; rev?: number } = {}) {
  const deps: TestStepsDeps = {
    suggest: vi.fn(async () => {
      if (data instanceof Error) throw data;
      return data;
    }),
    read: vi.fn(async () => ({ value: over.value ?? "", rev: over.rev ?? 7 })),
    write: vi.fn(async () => 8),
    ...over,
  };
  const close = vi.fn();
  render(<TestStepsDialog workItemId={62} deps={deps} close={close} />);
  return { deps, close };
}

test("loading: a skeleton with a status while the suggestion is written", async () => {
  setup(WRITE, { suggest: () => new Promise(() => {}) });
  expect(screen.getByRole("status").textContent).toContain("Reading the test case");
});

test("write mode: header, basis, one checked row per step; unchecking leaves a step out of the write", async () => {
  const { deps, close } = setup(WRITE);
  expect(await screen.findByText("Write test steps")).toBeTruthy();
  expect(screen.getByText("#62 Notification arrives · to Steps")).toBeTruthy();
  expect(screen.getByText("Tests #52 Notify the customer · 3 acceptance criteria")).toBeTruthy();
  expect(screen.getByText("2 other test cases (not repeated)")).toBeTruthy();
  expect(screen.getByTestId("ai-disclaimer").textContent).toBe("AI can make mistakes — read the steps before you use them.");
  const box = screen.getByLabelText("Include step 1") as HTMLInputElement;
  expect(box.checked).toBe(true);
  fireEvent.click(box);
  fireEvent.click(await screen.findByRole("button", { name: "Use 2 steps" }));
  await screen.findByText("2 steps added to Steps.");
  const [xml, rev] = (deps.write as ReturnType<typeof vi.fn>).mock.calls[0] as [string, number];
  expect(rev).toBe(7);
  expect(parseSteps(xml)!.items.map((i) => (i.kind === "step" ? i.action : ""))).toEqual(["Place an order", "Mark it ready"]);
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(close).toHaveBeenCalledWith("written");
});

test("write mode: an edited cell is what gets written", async () => {
  const { deps } = setup(WRITE);
  fireEvent.input(await screen.findByLabelText("Expected result for step 1"), { target: { value: "Signed in" } });
  fireEvent.click(screen.getByRole("button", { name: "Use 3 steps" }));
  await screen.findByText("3 steps added to Steps.");
  const xml = (deps.write as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
  expect(parseSteps(xml)!.items[0]).toMatchObject({ action: "Sign in", expected: "Signed in" });
});

test("improve mode: tags, the old text struck above the new, a lock on shared steps, filters", async () => {
  setup(improve(), { value: LIVE });
  expect(await screen.findByText("Improve test steps")).toBeTruthy();
  expect(screen.getByText("#62 Pick up an order · to Steps (3 steps today)")).toBeTruthy();
  expect(screen.getByText("Shared steps #61: Sign in as a customer")).toBeTruthy();
  expect(screen.getByLabelText("Not changed by Boardmate")).toBeTruthy();
  expect(screen.getByText("Go to stores").tagName).toBe("DEL");
  expect(screen.getByText("@store").className).toContain("ts-par");
  expect(screen.getAllByText("Changed").length).toBe(1);
  expect(screen.getAllByText("New").length).toBe(1);
  expect(screen.getByText("Shared steps and @parameters are kept as they are.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "1 new" }));
  expect(screen.getByRole("button", { name: "1 new" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText("Open Choose store")).toBeNull();
  expect(screen.getByText("Pick up the order")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "All 4" }));
  expect(screen.getByText("Open Choose store")).toBeTruthy();
});

test("improve mode: a rejected change keeps the original, shared steps and unchanged steps stay byte for byte", async () => {
  const { deps } = setup(improve(), { value: LIVE });
  fireEvent.click(await screen.findByLabelText("Keep the change to step 2"));
  fireEvent.click(screen.getByRole("button", { name: "Use 1 change" }));
  await screen.findByText("Steps updated.");
  const xml = (deps.write as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
  const base = parseSteps(LIVE)!;
  for (const item of base.items) expect(xml).toContain(item.raw!);
  expect(parseSteps(xml)!.items.at(-1)).toMatchObject({ id: 5, action: "Pick up the order" });
});

test("a revision change since the suggestion writes nothing", async () => {
  const { deps } = setup(WRITE, { rev: 9 });
  fireEvent.click(await screen.findByRole("button", { name: "Use 3 steps" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The steps changed — run again.");
  expect(deps.write).not.toHaveBeenCalled();
});

test("steps that can't be read when writing are never overwritten", async () => {
  const { deps } = setup(WRITE, { value: "<steps><weird/></steps>" });
  fireEvent.click(await screen.findByRole("button", { name: "Use 3 steps" }));
  expect((await screen.findByRole("alert")).textContent).toContain("can't read");
  expect(deps.write).not.toHaveBeenCalled();
});

test("Undo writes the previous steps back with a test on the new revision", async () => {
  const { deps, close } = setup(improve(), { value: LIVE });
  fireEvent.click(await screen.findByRole("button", { name: "Use 2 changes" }));
  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
  await screen.findByText("The steps are back as they were.");
  expect((deps.write as ReturnType<typeof vi.fn>).mock.calls[1]).toEqual([LIVE, 8]);
  // Something was written (and undone): the form still refreshes.
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(close).toHaveBeenCalledWith("written");
});

test("an error shows the message with Run again, which asks again", async () => {
  const { deps } = setup(new Error("The AI service is not responding"));
  expect((await screen.findByRole("alert")).textContent).toBe("The AI service is not responding");
  fireEvent.click(screen.getByRole("button", { name: "Run again" }));
  await waitFor(() => expect(deps.suggest).toHaveBeenCalledTimes(2));
});

test("not a test case: says Break down makes test cases with steps, and opens it", async () => {
  const deps = { suggest: vi.fn(async () => Promise.reject(Object.assign(new Error("x"), { code: "not-a-test-case" }))), read: vi.fn(), write: vi.fn() } as unknown as TestStepsDeps;
  const onBreakDown = vi.fn();
  render(<TestStepsDialog workItemId={53} deps={deps} close={vi.fn()} onBreakDown={onBreakDown} />);
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Test steps are written on test cases. Break down can make test cases with steps for this work item.",
  );
  expect(screen.queryByRole("button", { name: "Run again" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open Break down" }));
  expect(onBreakDown).toHaveBeenCalledTimes(1);
});

test("steps in a format Boardmate can't read: the page's own text, by the code", async () => {
  setup(Object.assign(new Error("x"), { code: "steps-unreadable" }));
  expect((await screen.findByRole("alert")).textContent).toBe(t("ts.unreadable"));
});

test("not a test case without a way to open Break down: the message only", async () => {
  setup(Object.assign(new Error("x"), { code: "not-a-test-case" }));
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: "Open Break down" })).toBeNull();
});

test("Escape and Cancel close without a result when nothing was written", async () => {
  const { close } = setup(WRITE);
  await screen.findByText("Write test steps");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(close).toHaveBeenCalledWith(undefined);
});

test("opened from a form with unsaved changes: asks to save first and suggests nothing", () => {
  const deps: TestStepsDeps = { suggest: vi.fn(async () => WRITE), read: vi.fn(), write: vi.fn() } as unknown as TestStepsDeps;
  const close = vi.fn();
  render(<TestStepsDialog workItemId={62} unsaved deps={deps} close={close} onBreakDown={vi.fn()} />);
  expect(screen.getByText("Save the work item first, then open Boardmate: Test steps again.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Open Break down" })).toBeNull();
  expect(deps.suggest).not.toHaveBeenCalled();
});

test("closing while the suggestion is written aborts its signal, so the reads and the AI call stop", async () => {
  let signal: AbortSignal | undefined;
  const { close } = setup(WRITE, {
    suggest: (s) => {
      signal = s;
      return new Promise(() => {});
    },
  });
  expect(signal?.aborted).toBe(false);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(signal?.aborted).toBe(true);
  expect(close).toHaveBeenCalledWith(undefined);
});

test("unmounting the dialog aborts a suggestion in progress", () => {
  let signal: AbortSignal | undefined;
  const deps: TestStepsDeps = {
    suggest: (s: AbortSignal) => {
      signal = s;
      return new Promise(() => {});
    },
    read: vi.fn(),
    write: vi.fn(),
  } as unknown as TestStepsDeps;
  const { unmount } = render(<TestStepsDialog workItemId={62} deps={deps} close={vi.fn()} />);
  unmount();
  expect(signal?.aborted).toBe(true);
});
