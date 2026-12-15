import { ADO_API_VERSION } from "@boardmate/shared";
import { adoFailure, type ToolExecContext, type ToolResult } from "./tool-common";
import { adoFetch } from "../ado-fetch";

// The response shape for teamsettings/iterations is built from ADO's documentation
// and is not live-verified against a real organization (especially how
// `attributes.timeFrame` is serialized). The parsing is therefore defensive.
//
// "current"/"next" are always resolved here via teamsettings and passed on as a
// regular path (UNDER '<path>'). The WIQL macro @CurrentIteration is not used:
// it requires team context in the URL and otherwise gives 400 or silently the default team.

const API_VERSION = ADO_API_VERSION;

const str = (x: unknown): string => (typeof x === "string" ? x : "");

export interface AdoIteration {
  name?: unknown;
  path?: unknown;
  attributes?: { startDate?: unknown; finishDate?: unknown; timeFrame?: unknown } | null;
}

export function parseIterations(body: unknown): AdoIteration[] | null {
  const value = (body as { value?: unknown } | null)?.value;
  return Array.isArray(value) ? (value as AdoIteration[]) : null;
}

export type IterationKeyword = "current" | "next";

/** "current"/"next" case-insensitive (and trimmed), otherwise null = a path. */
export function iterationKeyword(raw: string): IterationKeyword | null {
  const k = raw.trim().toLowerCase();
  return k === "current" || k === "next" ? k : null;
}

/** The message when the keyword can't be resolved — never an empty list that looks like "no work items". */
export const NO_SPRINT_MESSAGE: Record<IterationKeyword, string> = {
  current: "the project has no current sprint right now",
  next: "the project has no upcoming sprint scheduled right now",
};

type AdoCtx = Pick<ToolExecContext, "token" | "projectId" | "adoBaseUrl" | "fetchFn" | "signal">;

/** Earliest `timeFrame: "future"` — by startDate when it can be parsed, otherwise list order. */
function earliestFuture(list: AdoIteration[]): AdoIteration | undefined {
  const future = list.filter((i) => str(i.attributes?.timeFrame).toLowerCase() === "future" && str(i.path));
  const startOf = (i: AdoIteration) => {
    const t = Date.parse(str(i.attributes?.startDate));
    return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
  };
  return future.map((it, idx) => ({ it, idx })).sort((a, b) => startOf(a.it) - startOf(b.it) || a.idx - b.idx)[0]?.it;
}

/** Resolves "current" (teamsettings `$timeframe=current`) or "next" (earliest
 * upcoming iteration in teamsettings). Returns the path, null if none exists,
 * or a ready error result via adoFailure. */
export async function resolveIterationKeyword(
  which: IterationKeyword,
  ctx: AdoCtx,
): Promise<string | null | ToolResult> {
  const timeframe = which === "current" ? "$timeframe=current&" : "";
  const res = await adoFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/work/teamsettings/iterations?${timeframe}api-version=${API_VERSION}`,
    { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal },
  );
  if (!res.ok) return adoFailure(res.status, "iterations not found in the project");
  const list = parseIterations(await res.json().catch(() => null)) ?? [];
  const hit = which === "current" ? list[0] : earliestFuture(list);
  return str(hit?.path) || null;
}

/** "next after <path>" (case-insensitive): the sprint after a named sprint ("finish sprint 11"). Otherwise null. */
export function nextAfterTarget(raw: string): string | null {
  const m = /^\s*next\s+after\s+(\S.*?)\s*$/i.exec(raw);
  return m ? m[1] : null;
}

/** The message when the named sprint is the team's last: the assistant should ask, never guess a sprint. */
export function noSprintAfterMessage(path: string): string {
  return (
    `the team has no sprint after "${path}" — tell the user and ask whether a new sprint should be created ` +
    `(if so, a node step first and value "(1)" in the move)`
  );
}

/** The path without the classification group ("Project\Iteration\X" → "Project\X"), lowercase. */
function pathKey(path: string): string {
  const parts = path.split("\\").map((p) => p.trim()).filter(Boolean);
  const without = parts.length > 2 && parts[1].toLowerCase() === "iteration" ? [parts[0], ...parts.slice(2)] : parts;
  return without.join("\\").toLowerCase();
}

/**
 * The sprint after `path` among the team's sprints (teamsettings, same team as "current"/"next"): the one with
 * the earliest start date after the named sprint's start. If the named sprint has no dates, list order
 * applies. Gives the path, null when no sprint comes after, or a tool error (unknown sprint, ADO error).
 * `path` may be the full path (with or without \Iteration\) or an unambiguous sprint name.
 */
export async function resolveNextAfter(path: string, ctx: AdoCtx): Promise<string | null | ToolResult> {
  const res = await adoFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/work/teamsettings/iterations?api-version=${API_VERSION}`,
    { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal },
  );
  if (!res.ok) return adoFailure(res.status, "iterations not found in the project");
  const list = (parseIterations(await res.json().catch(() => null)) ?? []).filter((i) => str(i.path));
  const wanted = pathKey(path);
  let idx = list.findIndex((i) => pathKey(str(i.path)) === wanted);
  if (idx < 0 && !wanted.includes("\\")) {
    const byName = list.map((i, n) => ({ i, n })).filter(({ i }) => str(i.name).toLowerCase() === wanted);
    if (byName.length === 1) idx = byName[0].n;
  }
  if (idx < 0) {
    return {
      ok: false,
      content: `"${path}" is not one of the team's sprints — use list_iterations for valid paths and never make up a path`,
    };
  }
  const startOf = (i: AdoIteration) => Date.parse(str(i.attributes?.startDate));
  const start = startOf(list[idx]);
  if (Number.isNaN(start)) return str(list[idx + 1]?.path) || null;
  const later = list
    .map((it, n) => ({ it, n, t: startOf(it) }))
    .filter(({ n, t }) => n !== idx && !Number.isNaN(t) && t > start)
    .sort((a, b) => a.t - b.t || a.n - b.n);
  return str(later[0]?.it.path) || null;
}
