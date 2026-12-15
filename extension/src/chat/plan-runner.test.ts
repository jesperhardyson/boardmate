import { test, expect, vi } from "vitest";
import { checkPlanProposal, type PlanProposal } from "@boardmate/shared/src/plan";
import { retryableKeys, runPlan, type PlanDeps, type StepOutcome } from "./plan-runner";

class Maybe extends Error {}

function deps(over: Partial<PlanDeps> = {}): PlanDeps & { calls: string[] } {
  const calls: string[] = [];
  let next = 100;
  return {
    calls,
    createWorkItem: vi.fn(async (p) => {
      calls.push(`create:${p.title}:${p.parentId ?? "-"}:${p.iterationPath ?? "-"}`);
      return { id: next++, title: p.title, type: p.type, state: "New" };
    }),
    applyField: vi.fn(async (p) => {
      calls.push(`field:${p.workItemId}:${p.field}:${p.newValue}:${p.mode ?? "replace"}`);
    }),
    applyLink: vi.fn(async (p) => {
      calls.push(`link:${p.sourceId}->${p.targetId}`);
    }),
    createNode: vi.fn(async (p) => {
      calls.push(`node:${p.name}`);
      return { path: `${p.parentPath}\\${p.name}` };
    }),
    isMaybeCreated: (e) => e instanceof Maybe,
    ...over,
  };
}

const plan = (steps: unknown[]): PlanProposal => {
  const p = checkPlanProposal({ summary: "Plan", steps });
  if (!p) throw new Error("invalid plan in the test");
  return p;
};
const create = (title: string, parent?: unknown) => ({ kind: "create", proposal: { type: "Task", title }, ...(parent ? { parent } : {}) });
const row = (id: number) => ({ id, title: `T${id}`, type: "Task", current: "P" });
const all = (p: PlanProposal): Set<string> => {
  const s = new Set<string>();
  p.steps.forEach((st, i) => {
    if (st.kind === "move" || st.kind === "bulk") for (const it of st.items) s.add(`${i}:${it.id}`);
    else s.add(String(i));
  });
  return s;
};
const run = (p: PlanProposal, d: PlanDeps, selected = all(p), signal = new AbortController().signal, prior?: Map<string, StepOutcome>) =>
  runPlan(p, selected, d, () => {}, signal, prior);

test("steps run in order and (n) resolves to step n's new ID and path", async () => {
  const p = plan([
    { kind: "node", proposal: { kind: "iteration", parentPath: "P", name: "Sprint 8" } },
    { ...create("Story"), iterationRef: "(1)" },
    create("API", "(2)"),
    { kind: "field", target: "(3)", field: "System.IterationPath", newValue: "(1)", mode: "replace" },
    { kind: "link", source: "(2)", target: 42, type: "related", action: "add" },
  ]);
  const d = deps();
  const out = await run(p, d);
  expect(d.calls).toEqual([
    "node:Sprint 8",
    "create:Story:-:P\\Sprint 8",
    "create:API:100:-",
    "field:101:System.IterationPath:P\\Sprint 8:replace",
    "link:100->42",
  ]);
  expect(out.get("1")).toMatchObject({ status: "done", createdId: 100 });
  expect(out.get("0")).toMatchObject({ status: "done", createdPath: "P\\Sprint 8" });
});

test("error (A): dependent steps are skipped, directly and indirectly; independent ones still run", async () => {
  const p = plan([create("A"), create("B", "(1)"), create("C", "(2)"), create("D")]);
  const d = deps({
    createWorkItem: vi.fn(async (pp) => {
      if (pp.title === "A") throw new Error("TF401320: rule");
      return { id: 7, title: pp.title, type: "Task", state: "New" };
    }),
  });
  const out = await run(p, d);
  expect(out.get("0")).toEqual({ status: "failed", error: "TF401320: rule" });
  expect(out.get("1")?.status).toBe("skipped");
  expect(out.get("2")?.status).toBe("skipped");
  expect(out.get("3")?.status).toBe("done");
  expect(retryableKeys(out, p)).toEqual(new Set(["0", "1", "2"]));
});

test("may have been created: dependencies are skipped and the step is never rerun", async () => {
  const p = plan([create("A"), create("B", "(1)"), create("C")]);
  const d = deps({
    createWorkItem: vi.fn(async (pp) => {
      if (pp.title === "A") throw new Maybe("may have been created");
      if (pp.title === "C") throw new Error("no");
      return { id: 9, title: pp.title, type: "Task", state: "New" };
    }),
  });
  const out = await run(p, d);
  expect(out.get("0")?.status).toBe("maybe-created");
  expect(out.get("1")?.status).toBe("skipped");
  expect(retryableKeys(out, p)).toEqual(new Set(["2"]));
});

test("bulk selection: at most 4 concurrent calls, an error doesn't stop the rest", async () => {
  let inFlight = 0;
  let max = 0;
  const p = plan([{ kind: "move", field: "System.IterationPath", value: "P\\S8", items: Array.from({ length: 10 }, (_, i) => row(i + 1)) }]);
  const d = deps({
    applyField: vi.fn(async (pp) => {
      inFlight++;
      max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      if (pp.workItemId === 3) throw new Error("too many requests — try again later");
    }),
  });
  const out = await run(p, d);
  expect(max).toBeLessThanOrEqual(4);
  expect(max).toBeGreaterThan(1);
  expect(out.get("0:3")).toEqual({ status: "failed", error: "too many requests — try again later" });
  expect([...out.entries()].filter(([, o]) => o.status === "done")).toHaveLength(9);
});

test("bulk sends the same change per row with the mode", async () => {
  const p = plan([{ kind: "bulk", field: "System.Tags", newValue: "triage", mode: "add", items: [row(4), row(5)] }]);
  const d = deps();
  await run(p, d);
  expect(d.calls.sort()).toEqual(["field:4:System.Tags:triage:add", "field:5:System.Tags:triage:add"]);
});

test("only selected keys run", async () => {
  const p = plan([create("A"), { kind: "move", field: "System.IterationPath", value: "P\\S8", items: [row(4), row(5)] }]);
  const d = deps();
  const out = await run(p, d, new Set(["1:5"]));
  expect(d.calls).toEqual(["field:5:System.IterationPath:P\\S8:replace"]);
  expect(out.has("0")).toBe(false);
  expect(out.has("1:4")).toBe(false);
});

test("cancel: no new call starts, the rest is marked not run", async () => {
  const ctrl = new AbortController();
  const p = plan([create("A"), create("B"), create("C")]);
  const d = deps({
    createWorkItem: vi.fn(async (pp) => {
      if (pp.title === "A") ctrl.abort();
      return { id: 1, title: pp.title, type: "Task", state: "New" };
    }),
  });
  const out = await run(p, d, all(p), ctrl.signal);
  expect(d.createWorkItem).toHaveBeenCalledTimes(1);
  expect(out.get("0")?.status).toBe("done");
  expect(out.get("1")?.status).toBe("not-run");
  expect(out.get("2")?.status).toBe("not-run");
});

test("retry: successful steps aren't rerun and keep their IDs", async () => {
  const p = plan([create("A"), create("B", "(1)")]);
  const prior = new Map<string, StepOutcome>([
    ["0", { status: "done", createdId: 55 }],
    ["1", { status: "failed", error: "x" }],
  ]);
  const d = deps();
  const out = await run(p, d, retryableKeys(prior, p), new AbortController().signal, prior);
  expect(d.calls).toEqual(["create:B:55:-"]);
  expect(out.get("0")).toEqual({ status: "done", createdId: 55 });
  expect(out.get("1")?.status).toBe("done");
});

test("onUpdate gets running and then the outcome per key", async () => {
  const p = plan([create("A"), create("B")]);
  const updates: [string, string][] = [];
  await runPlan(p, all(p), deps(), (k, o) => updates.push([k, o.status]), new AbortController().signal);
  expect(updates).toEqual([
    ["0", "running"],
    ["0", "done"],
    ["1", "running"],
    ["1", "done"],
  ]);
});

test("bulk selection: a row with an uncertain outcome becomes may have been saved and isn't rerun", async () => {
  const p = plan([{ kind: "bulk", field: "System.Description", newValue: "addition", mode: "append", items: [row(4), row(5)] }]);
  const d = deps({
    applyField: vi.fn(async (pp) => {
      if (pp.workItemId === 4) throw new Maybe("may have been saved");
    }),
  });
  const out = await run(p, d);
  expect(out.get("0:4")?.status).toBe("maybe-created");
  expect(out.get("0:5")?.status).toBe("done");
  expect(retryableKeys(out, p).size).toBe(0);
});
