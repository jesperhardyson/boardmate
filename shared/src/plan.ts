import { checkMoveProposal, checkLinkProposal } from "./batch-proposals";
import { checkCreateProposal } from "./create-proposal";
import {
  FIELD_PROPOSAL_MODES,
  MAX_CREATE_PATH_LENGTH,
  type CreateProposal,
  type FieldProposalMode,
  type LinkProposal,
  type MoveProposalItem,
  type NodeProposal,
} from "./dto";
import { checkFieldProposal, proposalFieldKind } from "./field-proposals";
import { checkNodeProposal } from "./node-proposals";

// Plans in the chat: several suggestions in
// one approval. The same rules in the engine (propose_plan) and the client
// (the plan-proposal chunk). Each step is validated with the individual suggestions' own
// checks; a reference "(n)" points back to step n (1-based) and is resolved at
// run time to the id or path the step got.

/** An existing work item (#id) or an earlier step "(n)". */
export type StepRef = number | `(${number})`;
/** An earlier node step "(n)" as a path. */
export type NodeStepRef = `(${number})`;

/** A row in a bulk selection; `parent` = an earlier id in the same step (the backlog's children), for the indentation in the card. */
export type PlanRow = MoveProposalItem & { parent?: number };
/** The bulk selection's origin: `backlog` = the team's backlog iteration (the filter iteration "backlog"). */
interface RowsSource {
  items: PlanRow[];
  backlog?: string;
}

export type PlanStep =
  | {
      kind: "create";
      /** Without parentId when the parent is an earlier step (`parent`). */
      proposal: CreateProposal;
      parent?: StepRef;
      /** The path from an earlier node step, instead of proposal.iterationPath/areaPath. */
      iterationRef?: NodeStepRef;
      areaRef?: NodeStepRef;
    }
  | { kind: "field"; target: StepRef; field: string; newValue: string; mode: FieldProposalMode; displayName?: string }
  | ({ kind: "move"; field: string; value: string } & RowsSource)
  /** The same field change on many work items (bulk selection), e.g. priority or tag. */
  | ({ kind: "bulk"; field: string; newValue: string; mode: FieldProposalMode } & RowsSource)
  | { kind: "link"; source: StepRef; target: StepRef; type: LinkProposal["type"]; action: LinkProposal["action"] }
  | { kind: "node"; proposal: NodeProposal };

export interface PlanProposal {
  summary: string;
  steps: PlanStep[];
  /** Number of rows in the bulk selections (the move and bulk steps' work items). */
  rows: number;
}

export const MAX_PLAN_STEPS = 25;
export const MAX_PLAN_ROWS = 100;
/** More writes than this require a confirmation in the card's footer. */
export const PLAN_CONFIRM_OVER = 10;
/** Concurrent calls when a bulk selection runs. */
export const PLAN_PARALLEL = 4;
export const MAX_PLAN_SUMMARY = 200;

const REF = /^\((\d{1,3})\)$/;

export function parseStepRef(x: unknown): StepRef | null {
  if (typeof x === "number") return Number.isSafeInteger(x) && x > 0 ? x : null;
  if (typeof x !== "string") return null;
  const m = REF.exec(x);
  return m && Number(m[1]) > 0 ? (x as StepRef) : null;
}

/** Step index (0-based) for a reference "(n)", otherwise null. */
export function refIndex(ref: unknown): number | null {
  if (typeof ref !== "string") return null;
  const m = REF.exec(ref);
  return m && Number(m[1]) > 0 ? Number(m[1]) - 1 : null;
}

const isPathField = (field: string) => proposalFieldKind(field) === "path";
const nodeKindFor = (field: string): NodeProposal["kind"] => (field === "System.AreaPath" ? "area" : "iteration");

/** The indexes (0-based) the step depends on, in order and without duplicates. */
export function stepDependencies(step: PlanStep): number[] {
  const refs: unknown[] = [];
  if (step.kind === "create") refs.push(step.parent, step.iterationRef, step.areaRef);
  if (step.kind === "field") refs.push(step.target, step.newValue);
  if (step.kind === "move") refs.push(step.value);
  if (step.kind === "link") refs.push(step.source, step.target);
  const out: number[] = [];
  for (const r of refs) {
    const i = refIndex(r);
    if (i !== null && !out.includes(i)) out.push(i);
  }
  return out;
}

/** All steps that depend on step `index`, directly or indirectly, in order. */
export function dependentsOf(plan: PlanProposal, index: number): number[] {
  const hit = new Set([index]);
  const out: number[] = [];
  plan.steps.forEach((s, i) => {
    if (i <= index) return;
    if (stepDependencies(s).some((d) => hit.has(d))) {
      hit.add(i);
      out.push(i);
    }
  });
  return out;
}

/** The key for a step ("i") or a bulk selection row ("i:id") in the selection. */
export const stepKey = (index: number): string => String(index);
export const rowKey = (index: number, id: number): string => `${index}:${id}`;

/** Number of writes for the selection: selected regular steps plus selected rows in bulk selections. */
export function planWriteCount(plan: PlanProposal, selected: ReadonlySet<string>): number {
  let n = 0;
  plan.steps.forEach((s, i) => {
    if (s.kind === "move" || s.kind === "bulk") n += s.items.filter((it) => selected.has(rowKey(i, it.id))).length;
    else if (selected.has(stepKey(i))) n++;
  });
  return n;
}

type Kinds = PlanStep["kind"][];

/** A reference to a work item: #id, or an earlier create step. */
function itemRef(raw: unknown, index: number, kinds: Kinds): StepRef | null {
  const ref = parseStepRef(raw);
  if (ref === null) return null;
  const i = refIndex(ref);
  if (i === null) return ref;
  return i < index && kinds[i] === "create" ? ref : null;
}

/** A reference to a path: an earlier node step of the right kind. */
function pathRef(raw: unknown, index: number, kinds: Kinds, nodeKinds: (NodeProposal["kind"] | null)[], field: string): NodeStepRef | null {
  const i = refIndex(raw);
  if (i === null || i >= index || kinds[i] !== "node" || nodeKinds[i] !== nodeKindFor(field)) return null;
  return raw as NodeStepRef;
}

/** The rows with parent (only an earlier id in the same list) and the backlog's path, when they are valid. */
function rowsSource(o: Record<string, unknown>, items: MoveProposalItem[]): RowsSource {
  const raw = new Map<number, unknown>();
  if (Array.isArray(o.items)) for (const it of o.items) if (typeof it === "object" && it !== null) raw.set((it as PlanRow).id, (it as PlanRow).parent);
  const seen = new Set<number>();
  const out: RowsSource = {
    items: items.map((it) => {
      const parent = raw.get(it.id);
      const row: PlanRow = typeof parent === "number" && seen.has(parent) ? { ...it, parent } : it;
      seen.add(it.id);
      return row;
    }),
  };
  const b = o.backlog;
  if (typeof b === "string" && b.trim() && b.length <= MAX_CREATE_PATH_LENGTH) out.backlog = b;
  return out;
}

function checkStep(raw: unknown, index: number, kinds: Kinds, nodeKinds: (NodeProposal["kind"] | null)[]): PlanStep | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  switch (o.kind) {
    case "create": {
      const check = checkCreateProposal(o.proposal);
      if (!check.ok) return null;
      const step: Extract<PlanStep, { kind: "create" }> = { kind: "create", proposal: check.proposal };
      if (o.parent !== undefined) {
        const parent = itemRef(o.parent, index, kinds);
        if (parent === null || check.proposal.parentId !== undefined) return null;
        step.parent = parent;
      }
      for (const [key, field, own] of [
        ["iterationRef", "System.IterationPath", "iterationPath"],
        ["areaRef", "System.AreaPath", "areaPath"],
      ] as const) {
        if (o[key] === undefined) continue;
        const ref = pathRef(o[key], index, kinds, nodeKinds, field);
        if (ref === null || check.proposal[own] !== undefined) return null;
        step[key] = ref;
      }
      return step;
    }
    case "field": {
      const target = itemRef(o.target, index, kinds);
      if (target === null || typeof o.field !== "string" || typeof o.newValue !== "string") return null;
      if (!FIELD_PROPOSAL_MODES.includes(o.mode as FieldProposalMode)) return null;
      const mode = o.mode as FieldProposalMode;
      let newValue: string;
      if (isPathField(o.field) && refIndex(o.newValue) !== null) {
        const ref = pathRef(o.newValue, index, kinds, nodeKinds, o.field);
        if (ref === null || mode !== "replace") return null;
        newValue = ref;
      } else {
        const check = checkFieldProposal(o.field, mode, o.newValue);
        if (!check.ok) return null;
        newValue = check.value;
      }
      return {
        kind: "field",
        target,
        field: o.field,
        newValue,
        mode,
        ...(typeof o.displayName === "string" ? { displayName: o.displayName.slice(0, 256) } : {}),
      };
    }
    case "move": {
      if (typeof o.field !== "string" || !isPathField(o.field)) return null;
      const ref = refIndex(o.value) !== null ? pathRef(o.value, index, kinds, nodeKinds, o.field) : null;
      if (refIndex(o.value) !== null && ref === null) return null;
      // A reference is only checked as a path at run time; the rest of the check is the same.
      const check = checkMoveProposal({ field: o.field, value: ref ? "_" : o.value, items: o.items }, MAX_PLAN_ROWS);
      if (!check) return null;
      return { kind: "move", field: check.field, value: ref ?? check.value, ...rowsSource(o, check.items) };
    }
    case "bulk": {
      if (typeof o.field !== "string" || typeof o.newValue !== "string" || isPathField(o.field)) return null;
      if (!FIELD_PROPOSAL_MODES.includes(o.mode as FieldProposalMode)) return null;
      const mode = o.mode as FieldProposalMode;
      const value = checkFieldProposal(o.field, mode, o.newValue);
      // The rows with the same check as a move suggestion (the field there is only a carrier).
      const rows = checkMoveProposal({ field: "System.IterationPath", value: "_", items: o.items }, MAX_PLAN_ROWS);
      if (!value.ok || !rows) return null;
      return { kind: "bulk", field: o.field, newValue: value.value, mode, ...rowsSource(o, rows.items) };
    }
    case "link": {
      const source = itemRef(o.source, index, kinds);
      const target = itemRef(o.target, index, kinds);
      if (source === null || target === null || source === target) return null;
      // Type and action with the same rules as a single link suggestion (the ids are placeholders).
      const check = checkLinkProposal({ sourceId: 1, targetId: 2, type: o.type, action: o.action });
      if (!check) return null;
      return { kind: "link", source, target, type: check.type, action: check.action };
    }
    case "node": {
      const check = checkNodeProposal(o.proposal);
      return check.ok ? { kind: "node", proposal: check.proposal } : null;
    }
    default:
      return null;
  }
}

/** A valid plan, otherwise null. Every step must be valid: one invalid step fails the whole plan. */
export function checkPlanProposal(x: unknown): PlanProposal | null {
  if (typeof x !== "object" || x === null) return null;
  const { summary, steps } = x as Record<string, unknown>;
  if (typeof summary !== "string" || !summary.trim() || !Array.isArray(steps)) return null;
  if (steps.length === 0 || steps.length > MAX_PLAN_STEPS) return null;
  const kinds: Kinds = [];
  const nodeKinds: (NodeProposal["kind"] | null)[] = [];
  const out: PlanStep[] = [];
  let rows = 0;
  for (let i = 0; i < steps.length; i++) {
    const step = checkStep(steps[i], i, kinds, nodeKinds);
    if (!step) return null;
    if (step.kind === "move" || step.kind === "bulk") rows += step.items.length;
    if (rows > MAX_PLAN_ROWS) return null;
    kinds.push(step.kind);
    nodeKinds.push(step.kind === "node" ? step.proposal.kind : null);
    out.push(step);
  }
  return { summary: summary.trim().replace(/\s+/g, " ").slice(0, MAX_PLAN_SUMMARY), steps: out, rows };
}
