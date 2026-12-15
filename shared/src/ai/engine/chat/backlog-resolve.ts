import { ADO_API_VERSION } from "@boardmate/shared";
import { adoFailure, type ToolExecContext, type ToolResult } from "./tool-common";
import { adoFetch } from "../ado-fetch";
import { normalizeNodePath } from "../workitem/project-paths";

// The iteration filter "backlog" ("everything in the backlog"): work items on the team's backlog, not in a sprint.
// User's decision 2026-10-21:
// - IterationPath is EXACTLY the team's backlog iteration (teamsettings `backlogIteration`), not UNDER it — otherwise
//   everything in the sprints is included.
// - The types on the requirement level (backlogconfiguration `requirementBacklog`, i.e. Microsoft.RequirementCategory),
//   plus the bug category's types when the team's bugsBehavior is "asRequirements". No hard-coded type names, so
//   custom types in inherited processes are counted correctly. Test cases and anything outside the backlog levels are excluded.
// - States that are not Completed/Removed (resolved by the caller via the state categories).
// - PLUS the children on the task level (`taskBacklog`, Microsoft.TaskCategory) of those work items.
//
// The team is the project's default team (same as "current"/"next" in iteration-resolve.ts). The response shape of
// `teamsettings` (especially whether backlogIteration has `path` on ADO Server 2022) is based on the documentation and
// not verified live: parsing is defensive, and when the project's paths are available the value is matched against them.

const API_VERSION = ADO_API_VERSION;

export interface BacklogScope {
  /** The backlog iteration's path, in field form (Project\X). */
  iterationPath: string;
  /** The requirement level's types (+ bugs when they are on the backlog). */
  parentTypes: string[];
  /** The task level's types (the children that come along). */
  childTypes: string[];
}

/** "backlog", case-insensitive (and trimmed). */
export function isBacklogKeyword(raw: string): boolean {
  const k = raw.trim().toLowerCase();
  return k === "backlog";
}

type Ctx = Pick<ToolExecContext, "token" | "projectId" | "adoBaseUrl" | "fetchFn" | "signal" | "listPaths">;

const str = (x: unknown): string => (typeof x === "string" ? x : "");
const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};

/** The type names in a level/category: plain strings or {name}. */
function typeNames(level: unknown): string[] {
  const list = rec(level).workItemTypes;
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const t of list) {
    const name = typeof t === "string" ? t : str(rec(t).name);
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

const NO_BACKLOG = "could not determine the team's backlog (no backlog iteration or no types on the requirement level)";

/** The backlog's iteration and types, or a ready error result. */
export async function resolveBacklogScope(ctx: Ctx): Promise<BacklogScope | ToolResult> {
  const base = `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/work`;
  const init = { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal };
  const [settingsRes, configRes] = await Promise.all([
    adoFetch(ctx.fetchFn, `${base}/teamsettings?api-version=${API_VERSION}`, init),
    adoFetch(ctx.fetchFn, `${base}/backlogconfiguration?api-version=${API_VERSION}`, init),
  ]);
  if (!settingsRes.ok) return adoFailure(settingsRes.status, NO_BACKLOG);
  if (!configRes.ok) return adoFailure(configRes.status, NO_BACKLOG);
  const settings = rec(await settingsRes.json().catch(() => null));
  const config = rec(await configRes.json().catch(() => null));

  const iterationPath = await iterationFromSettings(settings, ctx);
  if (!iterationPath) return { ok: false, content: NO_BACKLOG };

  const parentTypes = typeNames(config.requirementBacklog);
  if (parentTypes.length === 0) return { ok: false, content: NO_BACKLOG };
  if (str(settings.bugsBehavior).toLowerCase() === "asrequirements") {
    for (const t of typeNames(config.bugWorkItems)) if (!parentTypes.includes(t)) parentTypes.push(t);
  }
  const childTypes = typeNames(config.taskBacklog).filter((t) => !parentTypes.includes(t));
  return { iterationPath, parentTypes, childTypes };
}

const NO_BACKLOG_ITERATION = "could not determine the team's backlog iteration";

/**
 * The paths that mean "no sprint" (the missing "iteration" filter, "stories without a sprint"): the team's
 * backlog iteration and the project root (the first segment), without duplicates. Only teamsettings is read — the
 * types are not needed. A ready error result when the backlog iteration cannot be determined.
 */
export async function resolveNoSprintPaths(ctx: Ctx): Promise<string[] | ToolResult> {
  const res = await adoFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/work/teamsettings?api-version=${API_VERSION}`,
    { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal },
  );
  if (!res.ok) return adoFailure(res.status, NO_BACKLOG_ITERATION);
  const path = await iterationFromSettings(rec(await res.json().catch(() => null)), ctx);
  if (!path) return { ok: false, content: NO_BACKLOG_ITERATION };
  const root = path.split("\\")[0];
  return root && root !== path ? [path, root] : [path];
}

/** The backlog iteration's path from teamsettings, in ADO's casing when the project's paths are available; "" if missing. */
async function iterationFromSettings(settings: Record<string, unknown>, ctx: Ctx): Promise<string> {
  const backlogIteration = rec(settings.backlogIteration);
  const name = str(backlogIteration.name).trim();
  const rawPath = str(backlogIteration.path).trim();
  const iterationPath = normalizeNodePath(rawPath || name, "iteration");
  if (!iterationPath) return "";
  return canonicalPath(iterationPath, rawPath === "" ? name : "", ctx);
}

/** The path in ADO's casing when the project's paths are available; a bare name (without path) is matched against the
 * last segment if unambiguous. Error or no match → the value as is. */
async function canonicalPath(path: string, bareName: string, ctx: Ctx): Promise<string> {
  if (!ctx.listPaths) return path;
  let paths: string[];
  try {
    paths = await ctx.listPaths("iteration");
  } catch {
    return path;
  }
  const exact = paths.find((p) => p.toLowerCase() === path.toLowerCase());
  if (exact) return exact;
  if (bareName) {
    const byName = paths.filter((p) => p.split("\\").at(-1)?.toLowerCase() === bareName.toLowerCase());
    if (byName.length === 1) return byName[0];
  }
  return path;
}
