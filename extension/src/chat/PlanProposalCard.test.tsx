import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import type { PlanProposal } from "@boardmate/shared/src/plan";
import { PlanProposalCard, type PlanProposalCardProps } from "./PlanProposalCard";
import type { PlanDeps } from "./plan-runner";
import { fill, t } from "../i18n/en-plan";
import { t as tc } from "../i18n/en-cards";

const row = (id: number) => ({ id, title: `Story ${id}`, type: "User Story", current: "P\\Sprint 7" });

const PLAN: PlanProposal = {
  summary: "Export with tasks",
  rows: 0,
  steps: [
    { kind: "create", proposal: { type: "User Story", title: "Export" } },
    { kind: "create", proposal: { type: "Task", title: "API" }, parent: "(1)" },
    { kind: "create", proposal: { type: "Task", title: "UI" }, parent: "(1)" },
  ],
};

function deps(over: Partial<PlanDeps> = {}): PlanDeps {
  let id = 500;
  return {
    createWorkItem: vi.fn(async (p) => ({ id: id++, title: p.title, type: p.type, state: "New" })),
    applyField: vi.fn(async () => undefined),
    applyLink: vi.fn(async () => undefined),
    createNode: vi.fn(async (p) => ({ path: `${p.parentPath}\\${p.name}` })),
    isMaybeCreated: () => false,
    ...over,
  };
}

function props(over: Partial<PlanProposalCardProps> = {}): PlanProposalCardProps {
  return { plan: PLAN, deps: deps(), onPersist: vi.fn(), onTrace: vi.fn(), onReject: vi.fn(), ...over };
}

/** "Run plan" (without a count); `n` = the number of writes the card counts (chips/confirmation), only as documentation. */
const runButton = (_n?: number) => screen.getByRole("button", { name: t("plan.run") });
const step = (n: number) => new RegExp(`step ${n},`);
/** A step's title: the button that expands it (K7). */
const fold = (name: string) => screen.getByRole("button", { name });
/** The footer's sum; with a failure it names the first one (K6). */
const sum = (counts: { done: number; failed: number; skipped: number }, reason?: string) =>
  fill(t("plan.summary"), counts) + (reason ? ` — ${reason}` : "");

test("header: eyebrow, summary and chips that are recounted when a step is unchecked", () => {
  render(<PlanProposalCard {...props()} />);
  expect(screen.getByText(fill(t("plan.eyebrow.review"), { n: 3 }))).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Export with tasks" })).toBeTruthy();
  expect(screen.getByText("3 work items to create")).toBeTruthy();
  expect(screen.getByText(t("plan.chip.none"))).toBeTruthy();
  expect((runButton() as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole("checkbox", { name: step(3) }));
  expect(screen.getByText("2 work items to create")).toBeTruthy();
});

test("references (n) are never shown raw: parent and step as readable text", () => {
  render(<PlanProposalCard {...props()} />);
  expect(screen.getAllByText("Under #(new) Export (created in step 1)")).toHaveLength(2);
  expect(screen.getByText(fill(t("plan.head.create"), { type: "User Story" }))).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/\(\d+\)/);
  expect(screen.getByText(t("plan.order.first").replace("{what}", fill(t("plan.first.create"), { type: "User Story" })).replace("{rest}", t("plan.rest.any")))).toBeTruthy();
});

const sprintPlan = (): PlanProposal => ({
  summary: "New sprint and backlog move",
  rows: 3,
  steps: [
    { kind: "node", proposal: { kind: "iteration", parentPath: "P", name: "Autumn", startDate: "2026-10-22", finishDate: "2026-10-25", addToTeam: true } },
    {
      kind: "move",
      field: "System.IterationPath",
      value: "(1)",
      backlog: "P",
      items: [
        { id: 3, title: "Filter", type: "User Story", current: "P" },
        { id: 22, title: "Filter UI", type: "Task", current: "P", parent: 3 },
        { id: 27, title: "Prioritize", type: "Task", current: "P\\Sprint 1", parent: 3 },
      ],
    },
  ],
});

test("new sprint + move: the node's grid, from → to, breakdown per type and indented children", () => {
  const { container } = render(<PlanProposalCard {...props({ plan: sprintPlan(), team: "Tailspin Team" })} />);
  expect(screen.getByText(t("plan.head.iteration"))).toBeTruthy();
  expect(screen.getByText("Autumn · Oct 22 – Oct 25")).toBeTruthy();
  // K7: every step starts collapsed; expanding the sprint step shows its name, dates, path and team.
  expect(fold(t("plan.head.iteration")).getAttribute("aria-expanded")).toBe("false");
  expect(fold("Move 3 work items").getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("P\\Autumn")).toBeNull();
  fireEvent.click(fold(t("plan.head.iteration")));
  expect(screen.getByText("Autumn")).toBeTruthy();
  expect(screen.getByText("Oct 22 – Oct 25")).toBeTruthy();
  expect(screen.getByText("P\\Autumn")).toBeTruthy();
  expect(screen.getByText(fill(t("plan.addToTeam"), { team: "Tailspin Team" }))).toBeTruthy();
  expect(screen.getByText("Move 3 work items")).toBeTruthy();
  expect(screen.getByText("Backlog · P")).toBeTruthy();
  expect(screen.getByText("Sprint Autumn (created in step 1)")).toBeTruthy();
  expect(screen.getByText(`1 User Story and their 2 Tasks. ${t("plan.backlogNote")}`)).toBeTruthy();
  expect(screen.getByText("1 sprint to create")).toBeTruthy();
  expect(screen.getByText("3 work items to move")).toBeTruthy();
  expect(screen.getByText("The sprint is created first. If that fails, nothing is moved.")).toBeTruthy();
  // Expanded: one row per work item, old → new ("No sprint" for the root), the children indented under their story.
  fireEvent.click(fold("Move 3 work items"));
  expect(fold("Move 3 work items").getAttribute("aria-expanded")).toBe("true");
  expect([...container.querySelectorAll("td.is-child")].map((td) => td.textContent)).toEqual(["#22 Filter UI", "#27 Prioritize"]);
  const cells = [...container.querySelectorAll(".plan-detail tbody tr")].map((tr) => tr.children[2].textContent);
  expect(cells).toEqual([`${tc("chat.noSprint")} → Sprint Autumn (created in step 1)`, `${tc("chat.noSprint")} → Sprint Autumn (created in step 1)`, "Sprint 1 → Sprint Autumn (created in step 1)"]);
  fireEvent.click(screen.getByRole("checkbox", { name: /#22/ }));
  expect(screen.getByText("Move 2 work items")).toBeTruthy();
  // Collapsing doesn't change what runs.
  fireEvent.click(fold("Move 2 work items"));
  expect(screen.getByText("2 work items to move")).toBeTruthy();
});

test("if the sprint is unchecked the move can't be selected, and that's explained", () => {
  render(<PlanProposalCard {...props({ plan: sprintPlan() })} />);
  fireEvent.click(screen.getByRole("checkbox", { name: step(1) }));
  const move = screen.getByRole("checkbox", { name: step(2) }) as HTMLInputElement;
  expect(move.checked).toBe(false);
  expect(move.disabled).toBe(true);
  expect(screen.getByText(fill(t("plan.dependsOn"), { n: 1 }))).toBeTruthy();
  fireEvent.click(fold("Move 0 work items"));
  expect((screen.getByRole("checkbox", { name: /#3 / }) as HTMLInputElement).disabled).toBe(true);
  expect((runButton() as HTMLButtonElement).disabled).toBe(true);
});

test("one work item in singular; a raw reference in the summary shows as (step n)", () => {
  const plan = { ...sprintPlan(), summary: "Sprint (1) and move" };
  render(<PlanProposalCard {...props({ plan })} />);
  expect(screen.getByRole("heading", { name: "Sprint (step 1) and move" })).toBeTruthy();
  fireEvent.click(fold("Move 3 work items"));
  fireEvent.click(screen.getByRole("checkbox", { name: /#22/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /#27/ }));
  expect(screen.getByText("Move 1 work item")).toBeTruthy();
  expect(screen.getByText("1 work item to move")).toBeTruthy();
});

test("a phase change moves focus to the heading; the status row is always there and fills during the run", async () => {
  const { container } = render(<PlanProposalCard {...props()} />);
  const live = container.querySelector('[role="status"]')!;
  expect(live.textContent).toBe("");
  fireEvent.click(runButton());
  expect(document.activeElement).toBe(screen.getByRole("heading"));
  await screen.findByText(fill(t("plan.summary"), { done: 3, failed: 0, skipped: 0 }));
  expect(container.querySelector('[role="status"]')).toBe(live);
});

test("a reload in the middle of a bulk selection: the step isn't marked as running", () => {
  const { container } = render(
    <PlanProposalCard
      {...props({
        plan: sprintPlan(),
        persisted: { selected: ["0", "1:3", "1:22", "1:27"], outcomes: [["0", { status: "done", createdPath: "P\\Autumn" }], ["1:3", { status: "done" }]], phase: "running" },
      })}
    />,
  );
  expect(container.querySelector('.plan-step[data-state="running"]')).toBeNull();
  expect(container.querySelectorAll('.plan-step[data-state="skipped"]')).toHaveLength(1);
});

test("while running: a progress bar and a prompt not to close the tab; afterwards the outcome as the heading, and the failed step opens", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const d = deps({
    applyField: vi.fn(async (p) => {
      await gate;
      if (p.workItemId === 27) throw new Error("The work item was changed by someone else in the meantime.");
    }),
  });
  render(
    <PlanProposalCard
      {...props({ plan: sprintPlan(), deps: d, team: "T", sprintUrl: (path) => `https://ado/board/${path}`, workItemUrl: (id) => `https://ado/${id}` })}
    />,
  );
  fireEvent.click(runButton());
  expect(await screen.findByText(t("plan.keepOpen"))).toBeTruthy();
  expect(screen.getByRole("button", { name: t("plan.stop") })).toBeTruthy();
  const bar = await screen.findByRole("progressbar", { name: t("plan.eyebrow.running") });
  expect(bar.getAttribute("aria-valuemax")).toBe("4");
  expect(screen.getByText(t("plan.eyebrow.running"))).toBeTruthy();
  release();
  expect(await screen.findByRole("heading", { name: "Sprint Autumn created, 2 of 3 work items moved" })).toBeTruthy();
  expect(screen.getByText(fill(t("plan.eyebrow.finished"), {}))).toBeTruthy();
  expect(screen.queryByRole("progressbar")).toBeNull();
  // The step with a failure opened by itself; the step that went well stays collapsed.
  expect(fold("Move 3 work items").getAttribute("aria-expanded")).toBe("true");
  expect(fold(t("plan.head.iteration")).getAttribute("aria-expanded")).toBe("false");
  expect(screen.getByRole("link", { name: "#27 Prioritize" }).getAttribute("href")).toBe("https://ado/27");
  const failed = fill(tc("chat.changeFailed"), { error: "The work item was changed by someone else in the meantime." });
  expect(screen.getByText(failed).className).toBe("is-bad");
  expect([...document.querySelectorAll("td.is-ok")].map((td) => td.textContent)).toEqual(["✓", "✓"]);
  // The outcome per step to the right; the footer names the first failure.
  expect(screen.getByText("2 of 3 work items moved")).toBeTruthy();
  expect(screen.getByText(t("plan.status.done"))).toBeTruthy();
  expect(screen.getByText(sum({ done: 3, failed: 1, skipped: 0 }, "#27: The work item was changed by someone else in the meantime."))).toBeTruthy();
  expect(screen.getByRole("link", { name: t("plan.board") }).getAttribute("href")).toBe("https://ado/board/P\\Autumn");
  expect(screen.getByRole("button", { name: t("plan.retry") })).toBeTruthy();
});

test("types without a known English plural show as they are; no parents in the list gives a flat breakdown", () => {
  const plan: PlanProposal = {
    summary: "Specs",
    rows: 2,
    steps: [
      {
        kind: "move",
        field: "System.IterationPath",
        value: "P\\Sprint 8",
        items: [
          { id: 1, title: "A", type: "Spec", current: "P\\Sprint 7" },
          { id: 2, title: "B", type: "Spec", current: "P\\Sprint 7" },
          { id: 3, title: "C", type: "Bug", current: "P\\Sprint 7", parent: 99 },
        ],
      },
    ],
  };
  render(<PlanProposalCard {...props({ plan })} />);
  expect(screen.getByText("2 Spec and 1 Bug.")).toBeTruthy();
  expect(screen.getByText("P\\Sprint 7")).toBeTruthy();
  expect(screen.getByText("P\\Sprint 8")).toBeTruthy();
});

test("a plan of one bulk step starts expanded: Include in plan, and Select all changes in the table", () => {
  const plan: PlanProposal = {
    summary: "Move unfinished",
    rows: 14,
    steps: [{ kind: "move", field: "System.IterationPath", value: "P\\Sprint 8", items: Array.from({ length: 14 }, (_, i) => row(i + 1)) }],
  };
  render(<PlanProposalCard {...props({ plan })} />);
  expect(fold("Move 14 work items").getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("checkbox", { name: "Include #3 Story 3, Iteration" })).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: step(1) }));
  expect((runButton() as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("checkbox", { name: /#3 Story 3/ }) as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByRole("checkbox", { name: tc("chat.changeSelectAll") }));
  expect(screen.getByText("Move 14 work items")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "Include #3 Story 3, Iteration" }));
  expect(screen.getByText("Move 13 work items")).toBeTruthy();
  // Collapsed, the step can still be included or left out as a whole.
  fireEvent.click(fold("Move 13 work items"));
  expect(screen.queryByRole("checkbox", { name: /#3 Story 3/ })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: step(1) }));
  expect(screen.getByText("Move 0 work items")).toBeTruthy();
});

test("more than 10 writes require confirmation in the footer before anything runs", async () => {
  const plan: PlanProposal = {
    summary: "Move",
    rows: 12,
    steps: [{ kind: "move", field: "System.IterationPath", value: "P\\Sprint 8", items: Array.from({ length: 12 }, (_, i) => row(i + 1)) }],
  };
  const d = deps();
  render(<PlanProposalCard {...props({ plan, deps: d })} />);
  fireEvent.click(runButton(12));
  expect(screen.getByText(fill(t("plan.confirm"), { n: 12 }))).toBeTruthy();
  expect(d.applyField).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: t("plan.confirmRun") }));
  await screen.findByText(fill(t("plan.summary"), { done: 12, failed: 0, skipped: 0 }));
  expect(d.applyField).toHaveBeenCalledTimes(12);
});

test("similar child: the create step is unchecked and marked", () => {
  const plan: PlanProposal = {
    summary: "Stories for #12",
    rows: 0,
    steps: [
      { kind: "create", proposal: { type: "User Story", title: "Export report", parentId: 12 } },
      { kind: "create", proposal: { type: "User Story", title: "Import data", parentId: 12 } },
    ],
  };
  render(<PlanProposalCard {...props({ plan, existing: [{ id: 30, title: "Export report", type: "User Story", state: "New" }] })} />);
  expect((screen.getByRole("checkbox", { name: step(1) }) as HTMLInputElement).checked).toBe(false);
  expect(screen.getByText(fill(t("plan.similar"), { id: 30, title: "Export report" }))).toBeTruthy();
  runButton(1);
});

test("error: a failed step and skipped dependencies, Retry gives a new approval", async () => {
  let fail = true;
  const d = deps({
    createWorkItem: vi.fn(async (p) => {
      if (p.title === "Export" && fail) throw new Error("TF401320");
      return { id: 9, title: p.title, type: p.type, state: "New" };
    }),
  });
  render(<PlanProposalCard {...props({ deps: d })} />);
  fireEvent.click(runButton(3));
  await screen.findByText(sum({ done: 0, failed: 1, skipped: 2 }, "TF401320"));
  // The failure is told under the step, in the error colour.
  expect(screen.getByText(fill(t("plan.status.failed"), { error: "TF401320" })).className).toBe("plan-status is-bad");
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: t("plan.retry") }));
  // A new approval: nothing runs until Run plan is clicked again.
  expect(d.createWorkItem).toHaveBeenCalledTimes(1);
  fireEvent.click(runButton(3));
  await screen.findByText(fill(t("plan.summary"), { done: 3, failed: 0, skipped: 0 }));
});

test("Stop cancels after the running step; the rest is marked not run", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const d = deps({
    createWorkItem: vi.fn(async (p) => {
      if (p.title === "Export") await gate;
      return { id: 1, title: p.title, type: p.type, state: "New" };
    }),
  });
  render(<PlanProposalCard {...props({ deps: d })} />);
  fireEvent.click(runButton(3));
  fireEvent.click(await screen.findByRole("button", { name: t("plan.stop") }));
  release();
  await screen.findByText(fill(t("plan.summary"), { done: 1, failed: 0, skipped: 0 }));
  expect(screen.getAllByText(t("plan.status.not-run"))).toHaveLength(2);
  expect(d.createWorkItem).toHaveBeenCalledTimes(1);
});

test("Reject writes nothing", () => {
  const d = deps();
  const onReject = vi.fn();
  render(<PlanProposalCard {...props({ deps: d, onReject })} />);
  fireEvent.click(screen.getByRole("button", { name: t("plan.reject") }));
  expect(onReject).toHaveBeenCalled();
  expect(d.createWorkItem).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: fill(t("plan.run"), { n: 3 }) })).toBeNull();
});

test("after a reload: read-only with outcomes, not run for the rest, Run remaining requires a click", async () => {
  const d = deps();
  render(
    <PlanProposalCard
      {...props({
        deps: d,
        persisted: { selected: ["0", "1", "2"], outcomes: [["0", { status: "done", createdId: 77 }]], phase: "running" },
      })}
    />,
  );
  expect(screen.getAllByText(t("plan.status.reloaded"))).toHaveLength(2);
  expect(screen.queryByRole("checkbox", { name: step(1) })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: t("plan.runRemaining") }));
  expect(d.createWorkItem).not.toHaveBeenCalled();
  fireEvent.click(runButton(2));
  await screen.findByText(fill(t("plan.summary"), { done: 3, failed: 0, skipped: 0 }));
  expect((d.createWorkItem as ReturnType<typeof vi.fn>).mock.calls.map(([p]) => p.parentId)).toEqual([77, 77]);
});

test("onPersist gets the selection and outcomes continuously", async () => {
  const onPersist = vi.fn();
  render(<PlanProposalCard {...props({ onPersist })} />);
  fireEvent.click(runButton(3));
  await screen.findByText(fill(t("plan.summary"), { done: 3, failed: 0, skipped: 0 }));
  const last = onPersist.mock.calls.at(-1)?.[0];
  expect(last.phase).toBe("finished");
  expect(last.outcomes.map(([k, o]: [string, { status: string }]) => [k, o.status])).toEqual([
    ["0", "done"],
    ["1", "done"],
    ["2", "done"],
  ]);
  expect(onPersist.mock.calls.some(([s]) => s.phase === "running")).toBe(true);
});

test("the status is announced with role=status while running", async () => {
  render(<PlanProposalCard {...props()} />);
  fireEvent.click(runButton(3));
  await waitFor(() => expect(within(document.body).getAllByRole("status").length).toBeGreaterThan(0));
});

const INDEPENDENT: PlanProposal = {
  summary: "Three",
  rows: 0,
  steps: [
    { kind: "create", proposal: { type: "Task", title: "A" } },
    { kind: "create", proposal: { type: "Task", title: "B" } },
    { kind: "create", proposal: { type: "Task", title: "C" } },
  ],
};

test("a reload in the middle of a step: the step counts as may have been created and is never rerun by Run remaining", async () => {
  const d = deps();
  render(
    <PlanProposalCard
      {...props({ plan: INDEPENDENT, deps: d, persisted: { selected: ["0", "1", "2"], outcomes: [["0", { status: "running" }]], phase: "running" } })}
    />,
  );
  expect(screen.getByText(t("plan.status.maybe-created"))).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: t("plan.runRemaining") }));
  fireEvent.click(runButton(2));
  await screen.findByText(sum({ done: 2, failed: 1, skipped: 0 }, t("plan.status.maybe-created")));
  expect((d.createWorkItem as ReturnType<typeof vi.fn>).mock.calls.map(([p]) => p.title)).toEqual(["B", "C"]);
});

test("reload: steps that depend on an uncertain step aren't offered in Run remaining", () => {
  render(<PlanProposalCard {...props({ persisted: { selected: ["0", "1", "2"], outcomes: [["0", { status: "running" }]], phase: "running" } })} />);
  expect(screen.queryByRole("button", { name: t("plan.runRemaining") })).toBeNull();
});

test("Retry: earlier outcomes show in the review and may have been created can't be checked", async () => {
  class Uncertain extends Error {
    uncertain = true;
  }
  let first = true;
  const d = deps({
    createWorkItem: vi.fn(async (p) => {
      if (first && p.title === "A") throw new Uncertain("may have been created");
      if (first && p.title === "C") throw new Error("no");
      return { id: 1, title: p.title, type: p.type, state: "New" };
    }),
  });
  render(<PlanProposalCard {...props({ plan: INDEPENDENT, deps: { ...d, isMaybeCreated: undefined } })} />);
  fireEvent.click(runButton(3));
  await screen.findByText(sum({ done: 1, failed: 2, skipped: 0 }, "may have been created"));
  first = false;
  fireEvent.click(screen.getByRole("button", { name: t("plan.retry") }));
  expect(screen.getByText(t("plan.status.maybe-created"))).toBeTruthy();
  const a = screen.getByRole("checkbox", { name: step(1) }) as HTMLInputElement;
  expect(a.checked).toBe(false);
  expect(a.disabled).toBe(true);
  fireEvent.click(runButton(1));
  await screen.findByText(sum({ done: 2, failed: 1, skipped: 0 }, "may have been created"));
  expect((d.createWorkItem as ReturnType<typeof vi.fn>).mock.calls.map(([p]) => p.title)).toEqual(["A", "B", "C", "C"]);
});

test("a double click on Run plan runs the plan once", async () => {
  const d = deps();
  render(<PlanProposalCard {...props({ plan: INDEPENDENT, deps: d })} />);
  const btn = runButton(3);
  fireEvent.click(btn);
  fireEvent.click(btn);
  await screen.findByText(fill(t("plan.summary"), { done: 3, failed: 0, skipped: 0 }));
  expect(d.createWorkItem).toHaveBeenCalledTimes(3);
});

test("the title field takes at most 255 characters", () => {
  render(<PlanProposalCard {...props()} />);
  expect((screen.getAllByLabelText(t("plan.titleField"))[0] as HTMLInputElement).maxLength).toBe(255);
});

test("a create step with an unusual hierarchy gets a warning row; the plan can still run", () => {
  const plan: PlanProposal = {
    summary: "Tasks under the test case",
    rows: 0,
    steps: [
      { kind: "create", proposal: { type: "Task", title: "A", parentId: 41, unusualParentType: "Test Case" } },
      { kind: "create", proposal: { type: "Task", title: "B", parentId: 41 } },
    ],
  };
  render(<PlanProposalCard {...props({ plan })} />);
  expect(screen.getAllByText(fill(t("plan.unusual"), { type: "Task", parent: "Test Case" }))).toHaveLength(1);
  runButton(2);
});

// --- K6: a plan of several bulk changes is one table ---

const pick = (id: number, title: string, current = "P\\Sprint 1") => ({ id, title, type: "User Story", current });
const bulkPlan = (n = 4): PlanProposal => {
  const items = Array.from({ length: n }, (_, i) => pick(50 + i, `Story ${50 + i}`, i === 0 ? "P" : "P\\Sprint 1"));
  return {
    summary: "Move and prioritize",
    rows: n + 2,
    steps: [
      { kind: "move", field: "System.IterationPath", value: "P\\Sprint 2", items },
      { kind: "bulk", field: "Microsoft.VSTS.Common.Priority", newValue: "1", mode: "replace", items: items.slice(-2) },
    ],
  };
};

test("K6: one table with Work item, Field, Change and Result; the header counts changes and work items", () => {
  const { container } = render(<PlanProposalCard {...props({ plan: bulkPlan() })} />);
  expect(container.querySelector(".plan-steps")).toBeNull();
  expect(container.querySelector(".plan-eyebrow")?.textContent).toBe(`${t("chat.aiSuggestion")} · ${fill(t("plan.eyebrow.changes"), { n: 6, m: 4 })}`);
  const rows = [...container.querySelectorAll("tbody tr")];
  expect(rows).toHaveLength(6);
  // The root iteration reads "No sprint"; the old priority isn't known, so only → new.
  expect(rows[0].children[2].textContent).toBe("Iteration");
  expect(rows[0].children[3].textContent).toBe(`${tc("chat.noSprint")} → Sprint 2`);
  expect(rows[1].querySelector("del")?.textContent).toBe("Sprint 1");
  expect(rows[4].children[2].textContent).toBe("Priority");
  expect(rows[4].children[3].textContent).toBe(" → 1");
  expect(screen.getByRole("checkbox", { name: "Include #53 Story 53, Priority" })).toBeTruthy();
});

test("K6: filter pills per field with counts; the header checkbox selects what's shown", () => {
  const { container } = render(<PlanProposalCard {...props({ plan: bulkPlan() })} />);
  const pills = within(screen.getByRole("group", { name: tc("chat.changeShow") })).getAllByRole("button");
  expect(pills.map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
    [`${tc("chat.changeAll")} 6`, "true"],
    ["Iteration 4", "false"],
    ["Priority 2", "false"],
  ]);
  fireEvent.click(pills[2]);
  expect(pills[2].getAttribute("aria-pressed")).toBe("true");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  // Unticking all shown leaves the iteration changes selected.
  fireEvent.click(screen.getByRole("checkbox", { name: tc("chat.changeSelectAll") }));
  expect(screen.getByText(fill(t("plan.eyebrow.changes"), { n: 4, m: 4 }))).toBeTruthy();
  fireEvent.click(pills[0]);
  expect(container.querySelectorAll("tbody tr")).toHaveLength(6);
  expect((screen.getByRole("checkbox", { name: tc("chat.changeSelectAll") }) as HTMLInputElement).checked).toBe(false);
});

test("K6: over the confirm threshold an inline warning asks first; per-row results and Retry failed afterwards", async () => {
  const d = deps({
    applyField: vi.fn(async (p) => {
      if (p.workItemId === 53 && p.field === "System.IterationPath") throw new Error("locked by another edit");
    }),
  });
  const { container } = render(<PlanProposalCard {...props({ plan: bulkPlan(9), deps: d })} />);
  fireEvent.click(runButton());
  // 11 writes on 9 work items: the confirmation is inline (no dialog), in the warning style.
  const confirm = container.querySelector(".plan-confirm")!;
  expect(confirm.textContent).toContain(fill(t("plan.confirm"), { n: 9 }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(d.applyField).not.toHaveBeenCalled();
  fireEvent.click(within(confirm as HTMLElement).getByRole("button", { name: t("plan.confirmRun") }));
  await screen.findByText(sum({ done: 10, failed: 1, skipped: 0 }, "#53: locked by another edit"));
  const bad = container.querySelectorAll("td.is-bad");
  expect([...bad].map((td) => td.textContent)).toEqual([fill(tc("chat.changeFailed"), { error: "locked by another edit" })]);
  expect(container.querySelectorAll("td.is-ok")).toHaveLength(10);
  fireEvent.click(screen.getByRole("button", { name: t("plan.retry") }));
  expect((screen.getByRole("checkbox", { name: "Include #53 Story 53, Iteration" }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole("checkbox", { name: "Include #50 Story 50, Iteration" }) as HTMLInputElement).disabled).toBe(true);
});

// --- K7: what each kind of step shows when expanded ---

test("K7: a field step and a link step show the work item and before → after when expanded", () => {
  const plan: PlanProposal = {
    summary: "Tag and link",
    rows: 0,
    steps: [
      { kind: "field", target: 12, field: "System.Tags", newValue: "carried over", mode: "add" },
      { kind: "link", source: 12, target: 7, type: "related", action: "remove" },
    ],
  };
  const { container } = render(
    <PlanProposalCard {...props({ plan, existing: [{ id: 12, title: "Checkout", type: "User Story", state: "Active" }] })} />,
  );
  fireEvent.click(fold(t("plan.head.field")));
  fireEvent.click(fold(t("plan.head.unlink")));
  const cells = [...container.querySelectorAll(".plan-detail tbody tr")].map((tr) => [...tr.children].map((td) => td.textContent));
  expect(cells).toEqual([
    ["#12 Checkout", " → +carried over", ""],
    ["#12 Checkout", `${t("plan.linkType.related")}: #7 → —`, ""],
  ]);
});

test("K7: after a reload during a run the header says interrupted and failed steps are open", () => {
  render(
    <PlanProposalCard
      {...props({
        plan: sprintPlan(),
        persisted: { selected: ["0", "1:3", "1:22"], outcomes: [["0", { status: "done", createdPath: "P\\Autumn" }], ["1:3", { status: "failed", error: "nope" }]], phase: "running" },
      })}
    />,
  );
  expect(screen.getByText(t("plan.eyebrow.reloaded"))).toBeTruthy();
  expect(fold("Move 2 work items").getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText(fill(tc("chat.changeFailed"), { error: "nope" }))).toBeTruthy();
});
