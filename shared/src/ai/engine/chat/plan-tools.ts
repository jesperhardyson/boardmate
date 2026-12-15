import { type FieldProposalMode, type PathRef as KnownPath, type WorkItemRef } from "@boardmate/shared";
import { checkPlanProposal, MAX_PLAN_ROWS, MAX_PLAN_STEPS, refIndex, type PlanRow } from "@boardmate/shared/src/plan";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import type { SearchHit } from "./search/search-types";
import type { ToolResult } from "./tool-common";

// propose_plan: several suggestions in one
// approval. Each step is validated with the same checks as the single
// suggestion tool (via `exec`), bulk selections run once and become rows with the
// actual ids, and the whole plan is finally checked with the shared
// checkPlanProposal. Writes NOTHING — the client runs the plan after a click.

export const PROPOSE_PLAN_TOOL: ToolDefinition = {
  name: "propose_plan",
  description:
    "Drafts a PLAN of several steps, shown as a card the user reviews, adjusts and runs. Creates or changes NOTHING. " +
    "Use when the user asks for several related things or a change to many work items. Steps in order; \"(n)\" " +
    "(1-based) points to step n: parent/target/source for a work item created there, path for a sprint/area created there. " +
    `At most ${MAX_PLAN_STEPS} steps. Steps: ` +
    "create {type, title, description?, acceptanceCriteria? (simple markdown), parent?, iterationPath?, areaPath?}; " +
    "field {target, field, newValue, mode?}; move {ids, field (System.IterationPath|System.AreaPath), value}; " +
    "link {source, target, type (child|parent|related), action?}; node {nodeKind (iteration|area), parentPath, name, " +
    "startDate?, finishDate?, addToTeam?}; for-each {query (as search_work_items; iteration \"backlog\" = the team's " +
    "backlog with tasks), action: {kind: move, field, value} or {kind: field, field, newValue, mode?}}. " +
    "New sprint + move there: step 1 node, step 2 for-each with value \"(1)\". The sprint after a named one: " +
    "\"next after <path>\". State per type by category: {kind: field, field: System.State, stateCategory: Completed} " +
    "instead of newValue.",
  parameters: {
    type: "object",
    properties: {
      summary: { type: "string", description: "e.g. \"Export with three tasks\"" },
      steps: {
        type: "array",
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["create", "field", "move", "link", "node", "for-each"] },
          },
          required: ["kind"],
        },
      },
    },
    required: ["summary", "steps"],
  },
};

type Ok<T> = { ok: true } & T;
type Fail = { ok: false; content: string };

export interface PlanToolDeps {
  /** An existing suggestion tool with the same checks as when called directly. */
  exec(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  /** A field value for a work item that does not exist yet (target "(n)" or bulk selection). */
  validateFieldValue(
    field: string,
    newValue: string,
    mode: unknown,
    knownType: string | undefined,
  ): Promise<Ok<{ field: string; newValue: string; mode: FieldProposalMode; displayName?: string }> | Fail>;
  /** The ids that exist in the project. */
  existingIds(ids: readonly number[]): Promise<Set<number> | ToolResult>;
  /** The bulk selection's search (same filters as search_work_items), at most MAX_PLAN_ROWS + 1 hits. */
  search(query: Record<string, unknown>): Promise<{ hits: SearchHit[]; truncated: boolean; backlog?: string } | ToolResult>;
  /** A path that exists in the project, in ADO's casing ('current'/'next'/'next after <path>' resolved). */
  resolvePath(field: string, raw: string): Promise<Ok<{ path: string }> | Fail>;
  /** The project's state categories per type (type → state → category); null when they can't be read. */
  stateCategories(): Promise<ReadonlyMap<string, Readonly<Record<string, string>>> | null>;
}

/** The categories that `stateCategory` in a bulk selection may point to (ADO's state categories). */
const STATE_CATEGORIES = ["Proposed", "InProgress", "Resolved", "Completed", "Removed"] as const;

const SINGLE_TOOL: Record<string, string> = {
  create: "propose_create_work_item",
  field: "propose_field_update",
  move: "propose_move_work_items",
  link: "propose_link",
  node: "propose_create_node",
};

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isRef = (x: unknown): x is `(${number})` => refIndex(x) !== null;
const fail = (step: number, content: string): ToolResult => ({ ok: false, content: `step ${step}: ${content}` });
const isFailure = (x: unknown): x is ToolResult => isRecord(x) && x.ok === false && typeof x.content === "string";

interface Built {
  raw: Record<string, unknown>;
  /** Created type (create) — for the state check when later steps point to (n). */
  type?: string;
  /** The node's parent (node) — a valid path that stands in for "(n)" during validation. */
  nodeParent?: string;
  /** More steps that this step became (state per type via stateCategory); come right after `raw`. */
  extra?: Record<string, unknown>[];
}

/** The fields where a step can have a reference "(n)" (same as stepDependencies in shared/src/plan.ts). */
const REF_KEYS: Record<string, readonly string[]> = {
  create: ["parent", "iterationRef", "areaRef"],
  field: ["target", "newValue"],
  move: ["value"],
  link: ["source", "target"],
};

/**
 * The steps in the plan's order. If a step became several (`extra`), later steps are shifted forward, and each reference
 * "(n)" — which the model wrote against its own steps — is recalculated to the same step in the new numbering.
 */
function flatten(built: Built[]): { steps: Record<string, unknown>[]; start: number[] } {
  const start: number[] = [];
  let next = 0;
  for (const b of built) {
    start.push(next);
    next += 1 + (b.extra?.length ?? 0);
  }
  const steps = built.flatMap((b) => {
    const raw = { ...b.raw };
    for (const key of REF_KEYS[String(raw.kind)] ?? []) {
      const idx = refIndex(raw[key]);
      if (idx !== null && start[idx] !== undefined) raw[key] = `(${start[idx] + 1})`;
    }
    return [raw, ...(b.extra ?? [])];
  });
  return { steps, start };
}

export async function proposePlan(args: Record<string, unknown>, deps: PlanToolDeps): Promise<ToolResult> {
  const summary = typeof args.summary === "string" ? args.summary : "";
  const steps = Array.isArray(args.steps) ? args.steps : null;
  if (!steps || steps.length === 0) return { ok: false, content: "give the steps (steps) in order" };
  if (steps.length > MAX_PLAN_STEPS) {
    return { ok: false, content: `at most ${MAX_PLAN_STEPS} steps in a plan — split it up or ask the user to narrow it down` };
  }
  if (steps.length === 1 && isRecord(steps[0]) && typeof steps[0].kind === "string" && SINGLE_TOOL[steps[0].kind]) {
    return { ok: false, content: `one action — use the regular suggestion tool (e.g. ${SINGLE_TOOL[steps[0].kind]})` };
  }

  const built: Built[] = [];
  // Create steps under an existing parent with an unusual hierarchy (the model should mention them).
  const unusual: { step: number; text: string }[] = [];
  const refs = new Map<number, WorkItemRef>();
  const paths: KnownPath[] = [];
  const collect = (r: ToolResult) => {
    for (const ref of r.refs ?? []) refs.set(ref.id, ref);
    for (const p of r.paths ?? []) paths.push(p);
  };

  for (let i = 0; i < steps.length; i++) {
    const n = i + 1;
    const s = steps[i];
    if (!isRecord(s)) return fail(n, "unknown step type");
    const refTo = (raw: unknown, kind: "create" | "node"): number | null => {
      const idx = refIndex(raw);
      return idx !== null && idx < i && built[idx]?.raw.kind === kind ? idx : null;
    };

    switch (s.kind) {
      case "create": {
        if (s.parent !== undefined && isRef(s.parent) && refTo(s.parent, "create") === null) {
          return fail(n, `${String(s.parent)} is not an earlier create step`);
        }
        const createArgs: Record<string, unknown> = {
          type: s.type,
          title: s.title,
          description: s.description,
          acceptanceCriteria: s.acceptanceCriteria,
          ...(s.parent !== undefined && !isRef(s.parent) ? { parentId: s.parent } : {}),
          ...(s.iterationPath !== undefined && !isRef(s.iterationPath) ? { iterationPath: s.iterationPath } : {}),
          ...(s.areaPath !== undefined && !isRef(s.areaPath) ? { areaPath: s.areaPath } : {}),
        };
        const r = await deps.exec("propose_create_work_item", createArgs);
        if (!r.ok || !r.createProposal) return fail(n, r.content);
        collect(r);
        const { unusualParentType } = r.createProposal;
        if (unusualParentType) unusual.push({ step: i, text: `unusual hierarchy (${r.createProposal.type} under ${unusualParentType})` });
        const raw: Record<string, unknown> = { kind: "create", proposal: r.createProposal };
        if (isRef(s.parent)) raw.parent = s.parent;
        for (const [key, own, field] of [
          ["iterationRef", "iterationPath", "System.IterationPath"],
          ["areaRef", "areaPath", "System.AreaPath"],
        ] as const) {
          if (!isRef(s[own])) continue;
          if (refTo(s[own], "node") === null) return fail(n, `${String(s[own])} is not an earlier sprint/area (${field})`);
          raw[key] = s[own];
        }
        built.push({ raw, type: r.createProposal.type });
        break;
      }
      case "field": {
        if (typeof s.field !== "string") return fail(n, "give the field (field)");
        const value = typeof s.newValue === "number" ? String(s.newValue) : s.newValue;
        if (typeof value !== "string") return fail(n, "newValue must be text");
        if (isRef(s.target)) {
          const idx = refTo(s.target, "create");
          if (idx === null) return fail(n, `${s.target} is not an earlier create step`);
          if (isRef(value)) {
            if (refTo(value, "node") === null) return fail(n, `${value} is not an earlier sprint/area`);
            built.push({ raw: { kind: "field", target: s.target, field: s.field, newValue: value, mode: "replace" } });
            break;
          }
          const v = await deps.validateFieldValue(s.field, value, s.mode, built[idx].type);
          if (!v.ok) return fail(n, v.content);
          built.push({
            raw: { kind: "field", target: s.target, field: v.field, newValue: v.newValue, mode: v.mode, ...(v.displayName ? { displayName: v.displayName } : {}) },
          });
          break;
        }
        if (isRef(value)) {
          const node = refTo(value, "node");
          if (node === null) return fail(n, `${value} is not an earlier sprint/area`);
          const r = await deps.exec("propose_field_update", { id: s.target, field: s.field, newValue: built[node].nodeParent, mode: "replace" });
          if (!r.ok || !r.fieldProposal) return fail(n, r.content);
          collect(r);
          built.push({ raw: { kind: "field", target: r.fieldProposal.id, field: r.fieldProposal.field, newValue: value, mode: "replace" } });
          break;
        }
        const r = await deps.exec("propose_field_update", { id: s.target, field: s.field, newValue: value, mode: s.mode });
        if (!r.ok || !r.fieldProposal) return fail(n, r.content);
        collect(r);
        const fp = r.fieldProposal;
        built.push({
          raw: { kind: "field", target: fp.id, field: fp.field, newValue: fp.newValue, mode: fp.mode, ...(fp.displayName ? { displayName: fp.displayName } : {}) },
        });
        break;
      }
      case "move": {
        const node = isRef(s.value) ? refTo(s.value, "node") : null;
        if (isRef(s.value) && node === null) return fail(n, `${String(s.value)} is not an earlier sprint/area`);
        // A reference is validated with the node's parent as path (already exists); the value becomes the reference.
        const r = await deps.exec("propose_move_work_items", {
          ids: s.ids,
          field: s.field,
          value: node !== null ? built[node].nodeParent : s.value,
          ...(node !== null ? { includeAlreadyThere: true } : {}),
        });
        if (!r.ok || !r.moveProposal) return fail(n, r.content);
        collect(r);
        built.push({ raw: { kind: "move", field: r.moveProposal.field, value: node !== null ? s.value : r.moveProposal.value, items: r.moveProposal.items } });
        break;
      }
      case "link": {
        const ends = [s.source, s.target];
        for (const e of ends) {
          if (isRef(e) && refTo(e, "create") === null) return fail(n, `${String(e)} is not an earlier create step`);
        }
        const action = s.action ?? "add";
        if (!ends.some(isRef)) {
          const r = await deps.exec("propose_link", { sourceId: s.source, targetId: s.target, type: s.type, action });
          if (!r.ok || !r.linkProposal) return fail(n, r.content);
          collect(r);
          const lp = r.linkProposal;
          built.push({ raw: { kind: "link", source: lp.sourceId, target: lp.targetId, type: lp.type, action: lp.action } });
          break;
        }
        const ids = ends.filter((e): e is number => typeof e === "number");
        if (ids.length > 0) {
          const found = await deps.existingIds(ids);
          if (isFailure(found)) return fail(n, found.content);
          const missing = ids.filter((id) => !(found as Set<number>).has(id));
          if (missing.length > 0) return fail(n, `${missing.map((id) => `#${id}`).join(", ")} does not exist in the project`);
        }
        built.push({ raw: { kind: "link", source: s.source, target: s.target, type: s.type, action } });
        break;
      }
      case "node": {
        const r = await deps.exec("propose_create_node", {
          kind: s.nodeKind,
          parentPath: s.parentPath,
          name: s.name,
          startDate: s.startDate,
          finishDate: s.finishDate,
          addToTeam: s.addToTeam,
        });
        if (!r.ok || !r.nodeProposal) return fail(n, r.content);
        collect(r);
        built.push({ raw: { kind: "node", proposal: r.nodeProposal }, nodeParent: r.nodeProposal.parentPath });
        break;
      }
      case "for-each": {
        const action = isRecord(s.action) ? s.action : null;
        if (!action || (action.kind !== "move" && action.kind !== "field") || typeof action.field !== "string") {
          return fail(n, "for-each needs action {kind: move|field, field, …}");
        }
        const found = await deps.search(isRecord(s.query) ? s.query : {});
        if (isFailure(found)) return fail(n, found.content);
        const { hits, truncated, backlog } = found as { hits: SearchHit[]; truncated: boolean; backlog?: string };
        if (truncated || hits.length > MAX_PLAN_ROWS) return fail(n, `the selection is more than ${MAX_PLAN_ROWS} work items — ask the user to narrow it down`);
        if (hits.length === 0) return fail(n, "no work items match the selection");
        for (const h of hits) refs.set(h.id, { id: h.id, title: h.title, type: h.type, state: h.state });
        const row = (h: SearchHit, current: string): PlanRow => ({
          id: h.id,
          title: h.title,
          type: h.type,
          current,
          ...(h.parent ? { parent: h.parent } : {}),
        });
        const items = (current: (h: SearchHit) => string): PlanRow[] => hits.map((h) => row(h, current(h)));
        // The card's origin and indentation (no effect on what runs).
        const source = backlog ? { backlog } : {};
        if (action.kind === "move" && action.stateCategory !== undefined) return fail(n, "stateCategory only applies to System.State");
        if (action.kind === "move") {
          const value = typeof action.value === "string" ? action.value : "";
          const node = isRef(value) ? refTo(value, "node") : null;
          if (isRef(value) && node === null) return fail(n, `${value} is not an earlier sprint/area`);
          let target = value;
          if (node === null) {
            const path = await deps.resolvePath(action.field, value);
            if (!path.ok) return fail(n, path.content);
            target = path.path;
          }
          const isIteration = action.field === "System.IterationPath";
          built.push({ raw: { kind: "move", field: action.field, value: target, items: items((h) => (isIteration ? h.iteration : "")), ...source } });
        } else if (action.stateCategory !== undefined) {
          const groups = await stateGroups(action, hits, deps);
          if (isFailure(groups)) return fail(n, groups.content);
          const steps: Record<string, unknown>[] = [];
          for (const g of groups) {
            let v: Awaited<ReturnType<PlanToolDeps["validateFieldValue"]>> | undefined;
            for (const type of g.types) {
              const check = await deps.validateFieldValue("System.State", g.state, action.mode, type);
              if (!check.ok) return fail(n, check.content);
              v ??= check;
            }
            if (!v || !v.ok) return fail(n, "the field could not be checked");
            steps.push({ kind: "bulk", field: v.field, newValue: v.newValue, mode: v.mode, items: g.items.map((h) => row(h, h.state)), ...source });
          }
          built.push({ raw: steps[0], ...(steps.length > 1 ? { extra: steps.slice(1) } : {}) });
        } else {
          const raw = typeof action.newValue === "number" ? String(action.newValue) : action.newValue;
          if (typeof raw !== "string") return fail(n, "newValue must be text");
          // The state is checked against each type in the selection (states differ between types).
          const types = action.field === "System.State" ? [...new Set(hits.map((h) => h.type))] : [undefined];
          let v: Awaited<ReturnType<PlanToolDeps["validateFieldValue"]>> | undefined;
          for (const type of types) {
            const check = await deps.validateFieldValue(action.field, raw, action.mode, type);
            if (!check.ok) return fail(n, check.content);
            v ??= check;
          }
          if (!v || !v.ok) return fail(n, "the field could not be checked");
          built.push({ raw: { kind: "bulk", field: v.field, newValue: v.newValue, mode: v.mode, items: items((h) => h.state), ...source } });
        }
        break;
      }
      default:
        return fail(n, "unknown step type");
    }
  }

  const { steps: flat, start } = flatten(built);
  // The step numbers in the card (after any split), not the model's own.
  const unusualText = unusual.map((u) => `step ${start[u.step] + 1}: ${u.text}`);
  if (flat.length > MAX_PLAN_STEPS) {
    return { ok: false, content: `at most ${MAX_PLAN_STEPS} steps in a plan (the state change became one step per type) — split it up or ask the user to narrow it down` };
  }
  const plan = checkPlanProposal({ summary, steps: flat });
  if (!plan) return { ok: false, content: "the plan could not be validated — check the references (n) and the steps' values" };
  if (plan.rows > MAX_PLAN_ROWS) return { ok: false, content: `at most ${MAX_PLAN_ROWS} work items in a bulk selection` };
  return {
    ok: true,
    content:
      "the plan is shown to the user, who can review, adjust and run it" +
      (unusualText.length > 0 ? `. ${unusualText.join("; ")} — not in the project's backlog hierarchy, mention it to the user.` : ""),
    planProposal: plan,
    ...(refs.size > 0 ? { refs: [...refs.values()] } : {}),
    ...(paths.length > 0 ? { paths } : {}),
  };
}

interface StateGroup {
  state: string;
  types: string[];
  items: SearchHit[];
}

/**
 * The bulk selection's state change via state category ("close what is done" = Completed): each hit's type gets
 * its own state in the category, from the project's state categories — never a guessed name. The hits are grouped
 * per state name in order of first occurrence; the same name for all types gives one group (one step).
 */
async function stateGroups(action: Record<string, unknown>, hits: SearchHit[], deps: PlanToolDeps): Promise<StateGroup[] | ToolResult> {
  const category = action.stateCategory;
  if (action.field !== "System.State") return { ok: false, content: "stateCategory only applies to System.State" };
  if (action.newValue !== undefined) return { ok: false, content: "give either newValue or stateCategory, not both" };
  if (typeof category !== "string" || !(STATE_CATEGORIES as readonly string[]).includes(category)) {
    return { ok: false, content: `stateCategory must be ${STATE_CATEGORIES.join(", ")}` };
  }
  let categories: Awaited<ReturnType<PlanToolDeps["stateCategories"]>> = null;
  try {
    categories = await deps.stateCategories();
  } catch {
    categories = null;
  }
  if (!categories || categories.size === 0) {
    return { ok: false, content: "the state categories could not be read right now — give the state (newValue) per type instead, or try again" };
  }
  const byLower = new Map([...categories].map(([type, states]) => [type.toLowerCase(), states]));
  const groups: StateGroup[] = [];
  for (const h of hits) {
    const states = byLower.get(h.type.toLowerCase()) ?? {};
    const inCategory = Object.keys(states).filter((s) => states[s] === category);
    if (inCategory.length === 0) return { ok: false, content: `the type "${h.type}" has no state in the category ${category} — exclude the type from the selection` };
    // Several states in the category: never guess — the model gives the state itself.
    if (inCategory.length > 1) {
      return { ok: false, content: `the type "${h.type}" has several states in the category ${category} (${inCategory.join(", ")}) — give newValue in one for-each per type` };
    }
    const state = inCategory[0];
    // Already in the target state: no row (it would not change anything).
    if (h.state === state) continue;
    let g = groups.find((x) => x.state === state);
    if (!g) groups.push((g = { state, types: [], items: [] }));
    if (!g.types.includes(h.type)) g.types.push(h.type);
    g.items.push(h);
  }
  if (groups.length === 0) return { ok: false, content: "no work items match the selection (all already have the state)" };
  return groups;
}
