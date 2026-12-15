import { fill, t } from "../i18n/en-plan";
import type { PersistedPlanState, PersistedStepOutcome } from "./chat-persistence";

// The plan card's saved state and trace turns. Lives in the lazy chunk (only
// the plan card imports it), so the hub's initial script doesn't grow.

const STATUSES = new Set(["pending", "running", "done", "failed", "skipped", "maybe-created", "not-run"]);
const PLAN_KEY = /^\d{1,3}(?::\d{1,10})?$/;
const MAX_PLAN_KEYS = 200;

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

function checkOutcome(x: unknown): PersistedStepOutcome | null {
  if (!isRecord(x) || typeof x.status !== "string" || !STATUSES.has(x.status)) return null;
  const out: PersistedStepOutcome = { status: x.status as PersistedStepOutcome["status"] };
  if (x.error !== undefined) {
    if (typeof x.error !== "string" || x.error.length > 1000) return null;
    out.error = x.error;
  }
  if (x.createdId !== undefined) {
    if (typeof x.createdId !== "number" || !Number.isSafeInteger(x.createdId) || x.createdId <= 0) return null;
    out.createdId = x.createdId;
  }
  if (x.createdPath !== undefined) {
    if (typeof x.createdPath !== "string" || x.createdPath.length > 4000) return null;
    out.createdPath = x.createdPath;
  }
  return out;
}

/** A saved state (sessionStorage) that can be trusted, otherwise null. */
export function checkPersistedPlanState(x: unknown): PersistedPlanState | null {
  if (!isRecord(x) || !Array.isArray(x.selected) || !Array.isArray(x.outcomes)) return null;
  if (x.phase !== "review" && x.phase !== "running" && x.phase !== "finished" && x.phase !== "rejected") return null;
  if (x.selected.length > MAX_PLAN_KEYS || x.outcomes.length > MAX_PLAN_KEYS) return null;
  if (!x.selected.every((k) => typeof k === "string" && PLAN_KEY.test(k))) return null;
  const outcomes: [string, PersistedStepOutcome][] = [];
  for (const e of x.outcomes) {
    if (!Array.isArray(e) || e.length !== 2 || typeof e[0] !== "string" || !PLAN_KEY.test(e[0])) return null;
    const o = checkOutcome(e[1]);
    if (!o) return null;
    outcomes.push([e[0], o]);
  }
  const state: PersistedPlanState = { selected: x.selected as string[], outcomes, phase: x.phase };
  if (x.titles !== undefined) {
    if (!Array.isArray(x.titles) || x.titles.length > MAX_PLAN_KEYS) return null;
    const ok = x.titles.every(
      (e) => Array.isArray(e) && e.length === 2 && Number.isInteger(e[0]) && typeof e[1] === "string" && e[1].length <= 255,
    );
    if (!ok) return null;
    state.titles = x.titles as [number, string][];
  }
  if (x.interrupted === true) state.interrupted = true;
  return state;
}

/** The trace turn after a plan (recognized by the engine's history-window.ts). */
export function planTrace(
  key: "chat.tracePlan" | "chat.tracePlanInterrupted",
  outcomes: Iterable<[string, PersistedStepOutcome]>,
): string {
  let done = 0;
  let failed = 0;
  let skipped = 0;
  const created: number[] = [];
  for (const [, o] of outcomes) {
    if (o.status === "done") done++;
    else if (o.status === "failed" || o.status === "maybe-created") failed++;
    else if (o.status === "skipped") skipped++;
    if (o.createdId !== undefined) created.push(o.createdId);
  }
  const ids = created.length > 0 ? fill(t("chat.tracePlanCreated"), { ids: created.map((id) => `#${id}`).join(", ") }) : "";
  return fill(t(key), { done, failed, skipped, created: ids });
}
