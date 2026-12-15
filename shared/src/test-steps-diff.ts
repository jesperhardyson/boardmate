// The model's suggested steps → validated items → rows the user picks from → the final list.
// The model's answer is untrusted: the originals always come back once, in their order (dropped ones unchanged), shared
// steps are never changed, and a reworded step that drops an @parameter is reverted.
import { MAX_STEP_TEXT } from "./dto";
import { clean, stepParams, type ParsedSteps, type StepItem } from "./test-steps";

/** maxNew caps the steps the answer adds; the originals always come back, however many there are. */
export const STEP_LIMITS = { maxNew: 20, maxText: MAX_STEP_TEXT };
export type StepLimits = typeof STEP_LIMITS;

export type StepRowStatus = "same" | "changed" | "added" | "shared";
export type StepRow = { status: StepRowStatus; item: StepItem; old?: { action: string; expected: string } };

/** Checks the model's `{ steps: [{ id?, action?, expected? }] }` against the original steps. */
export function validateSuggestion(base: ParsedSteps, answer: unknown, limits: StepLimits): { items: StepItem[] } | { error: string } {
  const steps = (answer as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(steps) || steps.length === 0) return { error: "The answer has no steps." };
  const byId = new Map(base.items.map((item, index) => [item.id, { item, index }]));
  // Models often reorder, repeat or drop an original among many steps: that never fails the answer. Each original keeps
  // its place (with its first usable rewording); a dropped one comes back unchanged; a new step follows the original
  // that came before it in the answer (before any original: first).
  const reworded = new Map<number, StepItem>();
  const after = new Map<number, StepItem[]>(); // original index (-1 = before all) → new steps
  let anchor = -1;
  let added = 0;
  for (const entry of steps) {
    if (!entry || typeof entry !== "object") return { error: "A step has the wrong shape." };
    const { id, action, expected } = entry as { id?: unknown; action?: unknown; expected?: unknown };
    if ((action !== undefined && typeof action !== "string") || (expected !== undefined && expected !== null && typeof expected !== "string")) {
      return { error: "A step has the wrong shape." };
    }
    const text = { action: clean(action ?? ""), expected: clean((expected as string | null | undefined) ?? "") };
    const usable = !!text.action && text.action.length <= limits.maxText && text.expected.length <= limits.maxText;
    const original = typeof id === "number" ? byId.get(id) : undefined;
    if (!original) {
      if (!usable) continue;
      if (++added > limits.maxNew) return { error: `The answer adds more than ${limits.maxNew} steps.` };
      after.set(anchor, [...(after.get(anchor) ?? []), { kind: "step", id: 0, ...text }]);
      continue;
    }
    anchor = original.index;
    const old = original.item;
    if (reworded.has(old.id)) continue;
    reworded.set(old.id, old.kind === "shared" || old.rich || !usable || !keepsParams(old, text) ? old : { kind: "step", id: old.id, ...text });
  }
  const items: StepItem[] = [...(after.get(-1) ?? [])];
  base.items.forEach((old, index) => {
    items.push(reworded.get(old.id) ?? old);
    items.push(...(after.get(index) ?? []));
  });
  if (items.length === 0) return { error: "The answer has no steps." };
  return { items };
}

/** One row per suggested item, compared with the original. */
export function stepRows(base: ParsedSteps, suggested: StepItem[]): StepRow[] {
  const byId = new Map(base.items.map((item) => [item.id, item]));
  return suggested.map((item) => {
    if (item.kind === "shared") return { status: "shared", item };
    const old = byId.get(item.id);
    if (!old || old.kind !== "step") return { status: "added", item };
    if (old.action === item.action && old.expected === item.expected) return { status: "same", item };
    return { status: "changed", item, old: { action: old.action, expected: old.expected } };
  });
}

/** The final steps: a rejected change goes back to the original, a rejected new step is dropped. */
export function applyChoices(base: ParsedSteps, suggested: StepItem[], rejected: Set<number>): StepItem[] {
  const byId = new Map(base.items.map((item) => [item.id, item]));
  const out: StepItem[] = [];
  stepRows(base, suggested).forEach((row, index) => {
    if (!rejected.has(index)) out.push(row.item);
    else if (row.status === "changed") out.push(byId.get(row.item.id)!);
    else if (row.status !== "added") out.push(row.item);
  });
  return out;
}

function keepsParams(old: { action: string; expected: string }, next: { action: string; expected: string }): boolean {
  const now = new Set(stepParams(`${next.action}\n${next.expected}`));
  return stepParams(`${old.action}\n${old.expected}`).every((p) => now.has(p));
}
