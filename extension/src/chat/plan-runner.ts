import { type CreateProposal, type CreateWorkItemResponse, type LinkProposal, type NodeProposal } from "@boardmate/shared";
import { PLAN_PARALLEL, refIndex, rowKey, stepDependencies, stepKey, type PlanProposal, type PlanStep, type StepRef } from "@boardmate/shared/src/plan";
import type { ChatProposal } from "./FieldProposalCard";

// The plan runner: runs exactly the selected steps and rows in order,
// with the user's token via the chat's existing write paths. Error handling A:
// a failed step skips its dependencies, the others keep running. No
// automatic retry; "may have been created" is never rerun. Pure logic without UI —
// imported only by the lazy plan card.

export interface PlanDeps {
  createWorkItem(p: CreateProposal): Promise<CreateWorkItemResponse>;
  /** Field change (onApproveProposal): the writer reads the revision itself right before writing. */
  applyField(p: ChatProposal): Promise<unknown>;
  applyLink(p: LinkProposal): Promise<void>;
  createNode(p: NodeProposal, beforeSend: () => boolean): Promise<{ path: string }>;
  /** Network error after POST: may have been created (work item or node). */
  isMaybeCreated(e: unknown): boolean;
}

export type StepStatus = "pending" | "running" | "done" | "failed" | "skipped" | "maybe-created" | "not-run";

export interface StepOutcome {
  status: StepStatus;
  error?: string;
  createdId?: number;
  createdPath?: string;
}

const errorText = (e: unknown): string => (e instanceof Error && e.message ? e.message : String(e));

/** Is the step finished (earlier run or now), with the ID/path it produced? */
const done = (o: StepOutcome | undefined): o is StepOutcome => o?.status === "done";

export async function runPlan(
  plan: PlanProposal,
  selected: ReadonlySet<string>,
  deps: PlanDeps,
  onUpdate: (key: string, o: StepOutcome) => void,
  signal: AbortSignal,
  prior?: ReadonlyMap<string, StepOutcome>,
): Promise<Map<string, StepOutcome>> {
  const out = new Map<string, StepOutcome>();
  // Successful outcomes from an earlier run apply (IDs for references).
  for (const [k, o] of prior ?? []) if (done(o)) out.set(k, o);
  const set = (key: string, o: StepOutcome) => {
    out.set(key, o);
    onUpdate(key, o);
  };

  const itemId = (ref: StepRef): number | undefined => {
    const i = refIndex(ref);
    return i === null ? (ref as number) : out.get(stepKey(i))?.createdId;
  };
  const pathOf = (ref: string): string | undefined => {
    const i = refIndex(ref);
    return i === null ? ref : out.get(stepKey(i))?.createdPath;
  };

  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    const key = stepKey(i);
    const keys =
      step.kind === "move" || step.kind === "bulk"
        ? step.items.map((it) => rowKey(i, it.id)).filter((k) => selected.has(k) && !done(out.get(k)))
        : selected.has(key) && !done(out.get(key))
          ? [key]
          : [];
    if (keys.length === 0) continue;

    if (signal.aborted) {
      for (const k of keys) set(k, { status: "not-run" });
      continue;
    }
    // A dependency that didn't succeed → the step is skipped (never another ID).
    if (stepDependencies(step).some((d) => !done(out.get(stepKey(d))))) {
      for (const k of keys) set(k, { status: "skipped" });
      continue;
    }

    if (step.kind === "move" || step.kind === "bulk") {
      await runRows(step, i, keys, deps, set, signal, pathOf);
      continue;
    }

    set(key, { status: "running" });
    try {
      set(key, await runStep(step, deps, itemId, pathOf, signal));
    } catch (e) {
      set(key, deps.isMaybeCreated(e) ? { status: "maybe-created", error: errorText(e) } : { status: "failed", error: errorText(e) });
    }
  }
  return out;
}

async function runStep(
  step: Exclude<PlanStep, { kind: "move" | "bulk" }>,
  deps: PlanDeps,
  itemId: (ref: StepRef) => number | undefined,
  pathOf: (ref: string) => string | undefined,
  signal: AbortSignal,
): Promise<StepOutcome> {
  switch (step.kind) {
    case "create": {
      const proposal: CreateProposal = { ...step.proposal };
      if (step.parent !== undefined) proposal.parentId = itemId(step.parent);
      if (step.iterationRef) proposal.iterationPath = pathOf(step.iterationRef);
      if (step.areaRef) proposal.areaPath = pathOf(step.areaRef);
      const created = await deps.createWorkItem(proposal);
      return { status: "done", createdId: created.id };
    }
    case "field": {
      const workItemId = itemId(step.target) as number;
      const newValue = refIndex(step.newValue) !== null ? (pathOf(step.newValue) as string) : step.newValue;
      await deps.applyField({
        workItemId,
        field: step.field,
        newValue,
        ...(step.mode !== "replace" ? { mode: step.mode } : {}),
        ...(step.displayName !== undefined ? { displayName: step.displayName } : {}),
      });
      return { status: "done" };
    }
    case "link":
      await deps.applyLink({
        sourceId: itemId(step.source) as number,
        targetId: itemId(step.target) as number,
        type: step.type,
        action: step.action,
      });
      return { status: "done" };
    case "node": {
      const created = await deps.createNode(step.proposal, () => !signal.aborted);
      return { status: "done", createdPath: created.path };
    }
  }
}

/** The rows in a bulk selection with at most PLAN_PARALLEL calls at a time; an error doesn't stop the rest. */
async function runRows(
  step: Extract<PlanStep, { kind: "move" | "bulk" }>,
  index: number,
  keys: string[],
  deps: PlanDeps,
  set: (key: string, o: StepOutcome) => void,
  signal: AbortSignal,
  pathOf: (ref: string) => string | undefined,
): Promise<void> {
  const value = step.kind === "move" ? (pathOf(step.value) as string) : step.newValue;
  const mode = step.kind === "bulk" && step.mode !== "replace" ? step.mode : undefined;
  const queue = [...keys];
  const worker = async () => {
    for (let k = queue.shift(); k !== undefined; k = queue.shift()) {
      if (signal.aborted) {
        set(k, { status: "not-run" });
        continue;
      }
      const id = Number(k.slice(String(index).length + 1));
      set(k, { status: "running" });
      try {
        await deps.applyField({ workItemId: id, field: step.field, newValue: value, ...(mode ? { mode } : {}) });
        set(k, { status: "done" });
      } catch (e) {
        // An uncertain outcome (e.g. a network error after the write) is never rerun.
        set(k, deps.isMaybeCreated(e) ? { status: "maybe-created", error: errorText(e) } : { status: "failed", error: errorText(e) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PLAN_PARALLEL, keys.length) }, worker));
}

/**
 * The keys "Retry failed steps" runs: failed steps and rows, plus
 * steps that were skipped because of them. Steps that "may have been created" (and what
 * depends on them) are never rerun.
 */
export function retryableKeys(outcomes: ReadonlyMap<string, StepOutcome>, plan: PlanProposal): Set<string> {
  const out = new Set<string>();
  plan.steps.forEach((step, i) => {
    const keys = step.kind === "move" || step.kind === "bulk" ? step.items.map((it) => rowKey(i, it.id)) : [stepKey(i)];
    for (const k of keys) {
      const o = outcomes.get(k);
      if (o?.status === "failed") out.add(k);
      if (o?.status === "skipped") {
        const deps = stepDependencies(step);
        if (deps.every((d) => out.has(stepKey(d)) || done(outcomes.get(stepKey(d))))) out.add(k);
      }
    }
  });
  return out;
}
