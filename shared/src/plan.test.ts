import { test, expect } from "vitest";
import {
  checkPlanProposal,
  dependentsOf,
  MAX_PLAN_ROWS,
  MAX_PLAN_STEPS,
  parseStepRef,
  planWriteCount,
  stepDependencies,
  type PlanProposal,
} from "./plan";

const create = (title: string, parent?: unknown) => ({
  kind: "create",
  proposal: { type: "Task", title },
  ...(parent !== undefined ? { parent } : {}),
});
const row = (id: number) => ({ id, title: `T${id}`, type: "User Story", current: "P\\Sprint 7" });

test("parseStepRef: #id as a number or (n) backwards, otherwise null", () => {
  expect(parseStepRef("(2)")).toBe("(2)");
  expect(parseStepRef(12)).toBe(12);
  for (const bad of ["(0)", "(x)", -1, 1.5, "12", "(1", null, undefined]) expect(parseStepRef(bad)).toBeNull();
});

test("checkPlanProposal accepts a chain with backward references", () => {
  const plan = checkPlanProposal({
    summary: "Export",
    steps: [
      create("Export"),
      create("API", "(1)"),
      { kind: "field", target: "(2)", field: "System.Title", newValue: "Export-API", mode: "replace" },
      { kind: "link", source: "(1)", target: 42, type: "related", action: "add" },
    ],
  });
  expect(plan?.steps).toHaveLength(4);
  expect(plan?.rows).toBe(0);
});

test.each([
  ["forward reference", [create("A", "(2)"), create("B")]],
  ["reference to itself", [create("A", "(1)")]],
  ["parent that is a field step", [{ kind: "field", target: 5, field: "System.Title", newValue: "x", mode: "replace" }, create("B", "(1)")]],
  ["parent that is a node", [{ kind: "node", proposal: { kind: "iteration", parentPath: "P", name: "S8" } }, create("B", "(1)")]],
  [
    "path that points to a work item",
    [create("A"), { kind: "move", field: "System.IterationPath", value: "(1)", items: [row(4)] }],
  ],
  ["empty bulk move", [create("A"), { kind: "move", field: "System.IterationPath", value: "P\\Sprint 8", items: [] }]],
  ["unknown step kind", [{ kind: "delete", target: 4 }, create("B")]],
  ["invalid title", [create(""), create("B")]],
])("checkPlanProposal rejects %s", (_n, steps) => {
  expect(checkPlanProposal({ summary: "x", steps })).toBeNull();
});

test("a node can be the path for later steps of the right kind", () => {
  const plan = checkPlanProposal({
    summary: "New sprint",
    steps: [
      { kind: "node", proposal: { kind: "iteration", parentPath: "P", name: "Sprint 8" } },
      { kind: "move", field: "System.IterationPath", value: "(1)", items: [row(4), row(5)] },
      { kind: "field", target: 9, field: "System.IterationPath", newValue: "(1)", mode: "replace" },
    ],
  });
  expect(plan?.rows).toBe(2);
  expect(
    checkPlanProposal({
      summary: "wrong kind",
      steps: [
        { kind: "node", proposal: { kind: "area", parentPath: "P", name: "Team" } },
        { kind: "move", field: "System.IterationPath", value: "(1)", items: [row(4)] },
      ],
    }),
  ).toBeNull();
});

test("caps: at most 25 steps and 100 rows", () => {
  expect(MAX_PLAN_STEPS).toBe(25);
  expect(MAX_PLAN_ROWS).toBe(100);
  const many = Array.from({ length: 26 }, (_, i) => create(`T${i}`));
  expect(checkPlanProposal({ summary: "x", steps: many })).toBeNull();
  const rows = (n: number, from: number) => Array.from({ length: n }, (_, i) => row(from + i));
  const move = (items: unknown[]) => ({ kind: "move", field: "System.IterationPath", value: "P\\S8", items });
  expect(checkPlanProposal({ summary: "x", steps: [move(rows(60, 1)), move(rows(40, 100))] })?.rows).toBe(100);
  expect(checkPlanProposal({ summary: "x", steps: [move(rows(60, 1)), move(rows(41, 100))] })).toBeNull();
});

test("stepDependencies and dependentsOf follow the chain, directly and indirectly", () => {
  const plan = checkPlanProposal({
    summary: "chain",
    steps: [create("1"), create("2", "(1)"), create("3", "(2)"), create("4")],
  }) as PlanProposal;
  expect(stepDependencies(plan.steps[2])).toEqual([1]);
  expect(dependentsOf(plan, 0)).toEqual([1, 2]);
  expect(dependentsOf(plan, 3)).toEqual([]);
});

test("planWriteCount counts selected steps and selected rows", () => {
  const plan = checkPlanProposal({
    summary: "x",
    steps: [create("A"), { kind: "move", field: "System.IterationPath", value: "P\\S8", items: [row(4), row(5), row(6)] }],
  }) as PlanProposal;
  expect(planWriteCount(plan, new Set(["0", "1:4", "1:6"]))).toBe(3);
  expect(planWriteCount(plan, new Set(["1", "1:99"]))).toBe(0); // the group key and unknown rows are not counted
});

test("bulk: the same field change on many work items counts as rows and is validated as a field suggestion", () => {
  const bulk = (newValue: string) => ({
    kind: "bulk",
    field: "Microsoft.VSTS.Common.Priority",
    newValue,
    mode: "replace",
    items: [row(4), row(5)],
  });
  const plan = checkPlanProposal({ summary: "Triage", steps: [bulk("1")] }) as PlanProposal;
  expect(plan.rows).toBe(2);
  expect(planWriteCount(plan, new Set(["0:4", "0:5"]))).toBe(2);
  expect(checkPlanProposal({ summary: "Triage", steps: [bulk("nine")] })).toBeNull();
});

test("bulk selection: parent per row (only an earlier id in the same step) and the backlog's path are included", () => {
  const plan = checkPlanProposal({
    summary: "x",
    steps: [
      {
        kind: "move",
        field: "System.IterationPath",
        value: "P\\S8",
        backlog: "P",
        items: [row(4), { ...row(5), parent: 4 }, { ...row(6), parent: 7 }, { ...row(7), parent: 6 }, { ...row(8), parent: "4" }],
      },
    ],
  }) as PlanProposal;
  const step = plan.steps[0] as Extract<PlanProposal["steps"][number], { kind: "move" }>;
  expect(step.backlog).toBe("P");
  expect(step.items.map((it) => it.parent)).toEqual([undefined, 4, undefined, 6, undefined]);
  const bad = checkPlanProposal({
    summary: "x",
    steps: [{ kind: "move", field: "System.IterationPath", value: "P\\S8", backlog: 3, items: [row(4)] }],
  }) as PlanProposal;
  expect("backlog" in bad.steps[0]).toBe(false);
});
