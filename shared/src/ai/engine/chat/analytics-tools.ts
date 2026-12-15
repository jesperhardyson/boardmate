import { ADO_API_VERSION } from "@boardmate/shared";
import type { InsightChart } from "@boardmate/shared/src/insight";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { stripFenceMarkers } from "@boardmate/shared/src/ai/fence";
import { adoReadFetch } from "../ado-fetch";
import { parseIterations } from "./iteration-resolve";
import { adoFailure, type ToolExecContext, type ToolResult } from "./tool-common";

// Sprint history and flow from Azure DevOps Analytics (OData, vso.analytics): velocity, a sprint's burndown and
// cycle/lead time with throughput. The model never writes OData: every query is built here from fixed text,
// GUIDs the engine resolved first (project, team, sprint), integer date keys and type names checked against the
// project's types (escaped as OData literals). Every filter also pins ProjectSK to the current project. Analytics
// that is off or not permitted gives a clear message, never zero. Not live-verified: that IterationSK/TeamSK equal
// the teamsettings and teams API ids, the snapshot's StateCategory, and the v4.0-preview response shapes.

export const ANALYTICS_TOOLS: ToolDefinition[] = [
  {
    name: "get_velocity",
    description: "Completed work per finished sprint (points and count) from Analytics. Show a short table.",
    parameters: {
      type: "object",
      properties: {
        team: { type: "string", description: "Default: the project's default team" },
        iterations: { type: "integer", description: "Finished sprints, 1–10 (default 6)" },
        types: { type: "array", items: { type: "string" }, description: "Default: the backlog's requirement types" },
      },
    },
  },
  {
    name: "get_burndown",
    description: "A sprint's burndown from Analytics: remaining work, points and open items per day.",
    parameters: {
      type: "object",
      properties: { iteration: { type: "string", description: "'current', a sprint name or path" }, team: { type: "string" } },
      required: ["iteration"],
    },
  },
  {
    name: "get_flow_metrics",
    description: "Cycle and lead time (p50/p85), throughput per week and the oldest items in progress, from Analytics.",
    parameters: {
      type: "object",
      properties: {
        days: { type: "integer", description: "7–180 (default 30)" },
        types: { type: "array", items: { type: "string" } },
        team: { type: "string" },
      },
    },
  },
];

export const ANALYTICS_TOOL_NAMES: ReadonlySet<string> = new Set(ANALYTICS_TOOLS.map((t) => t.name));

export const ANALYTICS_UNAVAILABLE =
  "Analytics isn't available in this project (it may be turned off, or you lack the View analytics permission) — no " +
  "numbers could be read; say so and never report them as zero";
export const ANALYTICS_UNSUPPORTED_VERSION =
  "The Analytics OData version Boardmate uses isn't supported by this server (410) — this is not a permission " +
  "issue; no numbers could be read; say so and never report them as zero";
const NOT_RESPONDING = (status: number | string) =>
  `Analytics is not responding right now (${status}) — temporary error; no numbers could be read, never report them as zero`;

/** Off, forbidden or not there: Server answers 404/501 when Analytics isn't installed or is turned off. */
const ANALYTICS_MISSING = new Set([401, 403, 404, 501]);
const ODATA_VERSION = "v4.0-preview";
const DAY_MS = 86_400_000;
const VELOCITY_DEFAULT = 6;
const VELOCITY_MAX = 10;
const FLOW_DEFAULT_DAYS = 30;
const FLOW_MIN_DAYS = 7;
const FLOW_MAX_DAYS = 180;
/** Rows read from Analytics for the completed items (newest first); more → the metrics say "the latest N". */
const COMPLETED_ROWS = 1000;
const OLDEST_IN_PROGRESS = 5;
/** Table rows in a result (the chart may have up to MAX_CHART_POINTS). */
const TABLE_ROWS = 20;
const BURNDOWN_MAX_DAYS = 31;
const TYPES_MAX = 10;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Failure = ToolResult & { ok: false };
const fail = (content: string): Failure => ({ ok: false, content });
const isFailure = (x: unknown): x is Failure => typeof x === "object" && x !== null && (x as { ok?: unknown }).ok === false;
const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
/** Untrusted ADO text (names, titles): no fence markers, one line, capped. */
const clean = (s: unknown, max = 120): string => {
  const t = stripFenceMarkers(str(s)).replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

// ---- Query builders (pure; exported for tests) -----------------------------------------------------------------

/** A GUID for an OData filter (unquoted, lowercase); anything else throws — never part of a query. */
function guid(x: string): string {
  if (!GUID.test(x)) throw new Error("not a GUID");
  return x.toLowerCase();
}
/** A date key (yyyymmdd) for an OData filter; anything but an 8-digit integer throws. */
function dateSK(x: number): number {
  if (!Number.isInteger(x) || x < 19000101 || x > 29991231) throw new Error("not a date key");
  return x;
}
const literal = (s: string) => `'${s.replace(/'/g, "''")}'`;
const anyOf = (field: string, values: readonly string[]) => `(${values.map((v) => `${field} eq ${v}`).join(" or ")})`;

interface Scope {
  projectId: string;
  teamId?: string;
  /** Type names checked against the project's types (validateTypes). */
  types?: readonly string[];
}

function scopeFilter(s: Scope): string[] {
  const parts = [`ProjectSK eq ${guid(s.projectId)}`];
  if (s.teamId) parts.push(`Teams/any(t:t/TeamSK eq ${guid(s.teamId)})`);
  if (s.types?.length) parts.push(anyOf("WorkItemType", s.types.map(literal)));
  return parts;
}

const SIZES = "StoryPoints with sum as StoryPoints, Effort with sum as Effort, Size with sum as Size";
const apply = (entity: string, filter: string[], groupby: string) =>
  `${entity}?$apply=${encodeURIComponent(`filter(${filter.join(" and ")})/${groupby}`)}`;

/** Completed items per sprint (by their current sprint and state category). */
export function velocityQuery(s: Scope & { iterationIds: readonly string[] }): string {
  const filter = [...scopeFilter(s), "StateCategory eq 'Completed'", anyOf("IterationSK", s.iterationIds.map(guid))];
  return apply("WorkItems", filter, `groupby((IterationSK), aggregate($count as Count, ${SIZES}))`);
}

/** Per day and state category in the sprint (daily snapshots), without removed items. */
export function burndownQuery(s: Scope & { iterationId: string; fromSK: number; toSK: number }): string {
  const filter = [
    ...scopeFilter(s),
    `IterationSK eq ${guid(s.iterationId)}`,
    `DateSK ge ${dateSK(s.fromSK)} and DateSK le ${dateSK(s.toSK)}`,
    "StateCategory ne 'Removed'",
  ];
  return apply("WorkItemSnapshot", filter, `groupby((DateSK, StateCategory), aggregate($count as Count, RemainingWork with sum as RemainingWork, ${SIZES}))`);
}

const odataQuery = (filter: string[], rest: string) => `WorkItems?$filter=${encodeURIComponent(filter.join(" and "))}&${rest}`;

/** The items completed since `fromSK` with their cycle and lead time, newest first. */
export function flowCompletedQuery(s: Scope & { fromSK: number }): string {
  const filter = [...scopeFilter(s), "StateCategory eq 'Completed'", `CompletedDateSK ge ${dateSK(s.fromSK)}`];
  return odataQuery(filter, `$select=WorkItemId,CompletedDateSK,CycleTimeDays,LeadTimeDays&$orderby=CompletedDateSK desc&$top=${COMPLETED_ROWS}`);
}

/** The oldest items in progress. */
export function flowInProgressQuery(s: Scope): string {
  const filter = [...scopeFilter(s), "StateCategory eq 'InProgress'", "InProgressDate ne null"];
  return odataQuery(filter, `$select=WorkItemId,Title,WorkItemType,State,InProgressDate&$orderby=InProgressDate asc&$top=${OLDEST_IN_PROGRESS}`);
}

/** Nearest-rank percentile; null for no values. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length))) - 1];
}

// ---- ADO reads ------------------------------------------------------------------------------------------------

const auth = (ctx: ToolExecContext) => ({ Authorization: `Bearer ${ctx.token}` });

/** GET JSON from the caller's ADO address (project-scoped URLs built here); a failure is a tool error. */
async function adoJson(url: string, ctx: ToolExecContext, notFound: string): Promise<Record<string, unknown> | Failure> {
  let res: Response;
  try {
    res = await adoReadFetch(ctx.fetchFn, url, { headers: auth(ctx), signal: ctx.signal });
  } catch {
    return fail("Azure DevOps is not responding right now — temporary error, ask the user to try again in a moment");
  }
  if (!res.ok) return adoFailure(res.status, notFound) as Failure;
  return rec(await res.json().catch(() => null));
}

/** The Analytics rows for a query (at most COMPLETED_ROWS); off, forbidden or missing → ANALYTICS_UNAVAILABLE. */
async function odata(query: string, ctx: ToolExecContext): Promise<Record<string, unknown>[] | Failure> {
  if (!ctx.analyticsBaseUrl) return fail(ANALYTICS_UNAVAILABLE);
  const url = `${ctx.analyticsBaseUrl}/${encodeURIComponent(ctx.projectId)}/_odata/${ODATA_VERSION}/${query}`;
  let res: Response;
  try {
    res = await adoReadFetch(ctx.fetchFn, url, { headers: { ...auth(ctx), Accept: "application/json" }, signal: ctx.signal });
  } catch {
    return fail(NOT_RESPONDING("no answer"));
  }
  if (res.status === 410) return fail(ANALYTICS_UNSUPPORTED_VERSION);
  if (ANALYTICS_MISSING.has(res.status)) return fail(ANALYTICS_UNAVAILABLE);
  if (res.status === 400) return fail("Analytics could not run the query (status 400) — no numbers could be read, never report them as zero");
  if (!res.ok) return fail(NOT_RESPONDING(`status ${res.status}`));
  const value = rec(await res.json().catch(() => null)).value;
  if (!Array.isArray(value)) return fail("unexpected response from Analytics — no numbers could be read");
  return value.slice(0, COMPLETED_ROWS).map(rec);
}

interface Team {
  id: string;
  name: string;
}

/** The named team (case-insensitive) or the project's default team, as an id; null when ADO gives no default team. */
async function resolveTeam(raw: unknown, ctx: ToolExecContext): Promise<Team | null | Failure> {
  const project = encodeURIComponent(ctx.projectId);
  const wanted = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!wanted) {
    const p = await adoJson(`${ctx.adoBaseUrl}/_apis/projects/${project}?api-version=${ADO_API_VERSION}`, ctx, "the project was not found");
    if (isFailure(p)) return p;
    const t = rec(p.defaultTeam);
    return GUID.test(str(t.id)) ? { id: str(t.id), name: clean(t.name, 100) } : null;
  }
  const body = await adoJson(`${ctx.adoBaseUrl}/_apis/projects/${project}/teams?$top=200&api-version=${ADO_API_VERSION}`, ctx, "the project's teams were not found");
  if (isFailure(body)) return body;
  const teams = (Array.isArray(body.value) ? body.value : [])
    .map(rec)
    .filter((t) => GUID.test(str(t.id)) && str(t.name) && (!str(t.projectId) || str(t.projectId).toLowerCase() === ctx.projectId.toLowerCase()));
  const hit = teams.find((t) => str(t.name).toLowerCase() === wanted);
  if (hit) return { id: str(hit.id), name: clean(hit.name, 100) };
  return fail(`no team "${clean(raw, 60)}" in the project — teams: ${teams.slice(0, 20).map((t) => clean(t.name, 60)).join(", ")}`);
}

const teamApi = (ctx: ToolExecContext, team: Team | null) =>
  `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/${team ? `${team.id}/` : ""}_apis/work`;

interface Sprint {
  id: string;
  name: string;
  path: string;
  /** yyyy-mm-dd, or "" when ADO gives no dates. */
  start: string;
  end: string;
  timeFrame: string;
}

const isoDay = (x: unknown): string => {
  const t = Date.parse(str(x));
  return Number.isNaN(t) ? "" : new Date(t).toISOString().slice(0, 10);
};
const skOf = (day: string) => Number(day.replace(/-/g, ""));
const dayOfSK = (sk: unknown): string => {
  const s = String(typeof sk === "number" ? sk : "");
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : "";
};
const today = () => new Date(Date.now()).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

async function teamSprints(team: Team | null, ctx: ToolExecContext): Promise<Sprint[] | Failure> {
  const body = await adoJson(`${teamApi(ctx, team)}/teamsettings/iterations?api-version=${ADO_API_VERSION}`, ctx, "the team's sprints were not found");
  if (isFailure(body)) return body;
  return (parseIterations(body) ?? []).flatMap((i) => {
    const id = str((i as { id?: unknown }).id);
    if (!GUID.test(id)) return [];
    return [{
      id,
      name: clean(i.name, 100),
      path: clean(i.path, 400),
      start: isoDay(i.attributes?.startDate),
      end: isoDay(i.attributes?.finishDate),
      timeFrame: str(i.attributes?.timeFrame).toLowerCase(),
    }];
  });
}

/** The model's types checked against the project's types (ADO's spelling); none → the backlog's requirement types
 * (or every type when they can't be read). */
async function resolveTypes(raw: unknown, team: Team | null, ctx: ToolExecContext, requirementsByDefault: boolean): Promise<{ types?: string[]; note?: string } | Failure> {
  const list = typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : [];
  const asked = list.filter((t): t is string => typeof t === "string" && t.trim() !== "").map((t) => t.trim());
  if (asked.length > TYPES_MAX) return fail(`at most ${TYPES_MAX} types`);
  if (asked.length > 0) {
    let known: string[] = [];
    try {
      known = (await ctx.listWorkItemTypes?.()) ?? [];
    } catch {
      known = [];
    }
    if (known.length === 0) return fail("the project's work item types could not be read right now — try again without types");
    const types: string[] = [];
    for (const t of asked) {
      const hit = known.find((k) => k.toLowerCase() === t.toLowerCase());
      if (!hit) return fail(`unknown type "${clean(t, 60)}" — the project's types: ${known.slice(0, 15).join(", ")}`);
      if (!types.includes(hit)) types.push(hit);
    }
    return { types };
  }
  if (!requirementsByDefault) return {};
  const config = await adoJson(`${teamApi(ctx, team)}/backlogconfiguration?api-version=${ADO_API_VERSION}`, ctx, "the backlog configuration was not found");
  const names = isFailure(config)
    ? []
    : (Array.isArray(rec(config.requirementBacklog).workItemTypes) ? (rec(config.requirementBacklog).workItemTypes as unknown[]) : [])
        .map((t) => (typeof t === "string" ? t : str(rec(t).name)))
        .filter((t) => t !== "" && t.length <= 128);
  return names.length > 0 ? { types: names.slice(0, TYPES_MAX) } : { note: "all work item types are counted (the backlog's requirement types could not be read)" };
}

/** Which size field the project uses: the one with the largest total (StoryPoints, Effort or Size), or null. */
function sizeField(rows: readonly Record<string, unknown>[]): "StoryPoints" | "Effort" | "Size" | null {
  const totals = (["StoryPoints", "Effort", "Size"] as const).map((f) => ({ f, sum: rows.reduce((s, r) => s + num(r[f]), 0) }));
  const best = totals.sort((a, b) => b.sum - a.sum)[0];
  return best.sum > 0 ? best.f : null;
}

const ok = (payload: unknown, chart?: InsightChart): ToolResult => ({ ok: true, content: JSON.stringify(payload), ...(chart ? { chart } : {}) });

// ---- The tools ------------------------------------------------------------------------------------------------

async function getVelocity(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const n = args.iterations === undefined ? VELOCITY_DEFAULT : args.iterations;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > VELOCITY_MAX) return fail(`iterations must be 1–${VELOCITY_MAX}`);
  const team = await resolveTeam(args.team, ctx);
  if (isFailure(team)) return team;
  const types = await resolveTypes(args.types, team, ctx, true);
  if (isFailure(types)) return types;
  const sprints = await teamSprints(team, ctx);
  if (isFailure(sprints)) return sprints;
  const past = sprints
    .filter((s) => s.timeFrame === "past" || (s.end !== "" && s.end < today() && s.timeFrame !== "current" && s.timeFrame !== "future"))
    .sort((a, b) => (a.end < b.end ? 1 : a.end > b.end ? -1 : 0))
    .slice(0, n)
    .reverse();
  if (past.length === 0) return fail("the team has no finished sprints yet");
  const rows = await odata(velocityQuery({ projectId: ctx.projectId, teamId: team?.id, types: types.types, iterationIds: past.map((s) => s.id) }), ctx);
  if (isFailure(rows)) return rows;
  const field = sizeField(rows);
  const bySprint = new Map(rows.map((r) => [str(r.IterationSK).toLowerCase(), r]));
  const table = past.map((s) => {
    const r = bySprint.get(s.id.toLowerCase()) ?? {};
    return { sprint: s.name, start: s.start, end: s.end, completedItems: num(r.Count), ...(field ? { points: round1(num(r[field])) } : {}) };
  });
  const avg = (f: (r: (typeof table)[number]) => number) => round1(table.reduce((s, r) => s + f(r), 0) / table.length);
  const payload = {
    ...(team ? { team: team.name } : {}),
    sprints: table,
    average: { completedItems: avg((r) => r.completedItems), ...(field ? { points: avg((r) => r.points ?? 0) } : {}) },
    ...(types.types ? { types: types.types } : {}),
    note: [`Counted by each item's current sprint and a Completed state${field ? `; points = ${field}` : ""}.`, types.note].filter(Boolean).join(" "),
  };
  const chart: InsightChart = {
    kind: "bar",
    title: "Velocity",
    unit: field ? "points" : "items",
    labels: table.map((r) => r.sprint.slice(0, 40)),
    series: [{ name: "Completed", values: table.map((r) => (field ? (r.points ?? 0) : r.completedItems)) }],
  };
  return ok(payload, chart);
}

/** "current", a sprint name or a path among the team's sprints. */
function findSprint(raw: unknown, sprints: readonly Sprint[]): Sprint | Failure {
  const wanted = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!wanted) return fail("give the sprint ('current', a name or a path)");
  const key = (p: string) => p.toLowerCase().replace(/\\iteration\\/, "\\");
  const hit =
    wanted === "current"
      ? sprints.find((s) => s.timeFrame === "current")
      : sprints.find((s) => key(s.path) === key(wanted)) ?? (sprints.filter((s) => s.name.toLowerCase() === wanted).length === 1 ? sprints.find((s) => s.name.toLowerCase() === wanted) : undefined);
  if (hit) return hit;
  if (wanted === "current") return fail("the team has no current sprint right now");
  return fail(`"${clean(raw, 80)}" is not one of the team's sprints — the team's sprints: ${sprints.slice(-15).map((s) => s.name).join(", ")}`);
}

async function getBurndown(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const team = await resolveTeam(args.team, ctx);
  if (isFailure(team)) return team;
  const sprints = await teamSprints(team, ctx);
  if (isFailure(sprints)) return sprints;
  const sprint = findSprint(args.iteration, sprints);
  if (isFailure(sprint)) return sprint;
  if (!sprint.start || !sprint.end) return fail(`the sprint ${sprint.name} has no dates — set them in the team's sprint settings`);
  const now = today();
  if (sprint.start > now) return fail(`the sprint ${sprint.name} hasn't started yet (starts ${sprint.start})`);
  const last = sprint.end < now ? sprint.end : now;
  // The chart shows the whole sprint (≤ 31 days, otherwise the 31 days up to the last day), the query never asks for a future day.
  let first = sprint.start;
  let span = Math.round((Date.parse(sprint.end) - Date.parse(first)) / DAY_MS) + 1;
  const note: string[] = [];
  if (span > BURNDOWN_MAX_DAYS) {
    // Anchored on the last day with data (the sprint's end or today), so a running sprint never shows only future days.
    const back = addDays(last, -(BURNDOWN_MAX_DAYS - 1));
    first = back > sprint.start ? back : sprint.start;
    span = BURNDOWN_MAX_DAYS;
    note.push(`only the ${BURNDOWN_MAX_DAYS} days up to ${last} are shown`);
  }
  const types = await resolveTypes(args.types, team, ctx, false);
  if (isFailure(types)) return types;
  const queryFrom = first < last ? first : last;
  const rows = await odata(burndownQuery({ projectId: ctx.projectId, teamId: team?.id, types: types.types, iterationId: sprint.id, fromSK: skOf(queryFrom), toSK: skOf(last) }), ctx);
  if (isFailure(rows)) return rows;
  const field = sizeField(rows);
  const byDay = new Map<string, { remainingWork: number; openItems: number; remainingPoints: number }>();
  for (const r of rows) {
    const day = dayOfSK(r.DateSK);
    if (!day) continue;
    const d = byDay.get(day) ?? { remainingWork: 0, openItems: 0, remainingPoints: 0 };
    d.remainingWork += num(r.RemainingWork);
    if (str(r.StateCategory) !== "Completed") {
      d.openItems += num(r.Count);
      if (field) d.remainingPoints += num(r[field]);
    }
    byDay.set(day, d);
  }
  const labels = Array.from({ length: span }, (_, i) => addDays(first, i));
  const days = labels.filter((d) => byDay.has(d)).map((d) => {
    const v = byDay.get(d)!;
    return { date: d, remainingWork: round1(v.remainingWork), openItems: v.openItems, ...(field ? { remainingPoints: round1(v.remainingPoints) } : {}) };
  });
  if (days.length === 0) return ok({ sprint: sprint.name, start: sprint.start, end: sprint.end, days: [], note: "Analytics has no daily data for this sprint yet" });
  // One unit on the axis: remaining work when the team tracks it, otherwise points, otherwise open items.
  const metric = days.some((d) => d.remainingWork > 0) ? "remainingWork" : field && days.some((d) => (d.remainingPoints ?? 0) > 0) ? "remainingPoints" : "openItems";
  const unit = metric === "remainingWork" ? "hours" : metric === "remainingPoints" ? "points" : "items";
  const values = labels.map((d) => {
    const v = days.find((x) => x.date === d);
    return v ? ((v as unknown as Record<string, number>)[metric] ?? 0) : null;
  });
  const startValue = values.find((v) => v !== null) ?? 0;
  const ideal = labels.map((_, i) => round1(span > 1 ? startValue * (1 - i / (span - 1)) : 0));
  // The table: every k-th day and the last, at most TABLE_ROWS.
  const step = Math.ceil(days.length / TABLE_ROWS);
  const table = days.filter((_, i) => i % step === 0 || i === days.length - 1);
  if (step > 1) note.push(`every ${step}th day is listed`);
  const payload = { ...(team ? { team: team.name } : {}), sprint: sprint.name, start: sprint.start, end: sprint.end, days: table, ...(note.length ? { note: note.join("; ") } : {}) };
  const chart: InsightChart = {
    kind: "line",
    title: `Burndown ${sprint.name}`.slice(0, 120),
    unit,
    labels: labels.map((d) => d.slice(5)),
    series: [
      { name: "Remaining", values },
      { name: "Ideal", values: ideal },
    ],
  };
  return ok(payload, chart);
}

async function getFlowMetrics(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const days = args.days === undefined ? FLOW_DEFAULT_DAYS : args.days;
  if (typeof days !== "number" || !Number.isInteger(days) || days < FLOW_MIN_DAYS || days > FLOW_MAX_DAYS) {
    return fail(`days must be ${FLOW_MIN_DAYS}–${FLOW_MAX_DAYS}`);
  }
  const team = await resolveTeam(args.team, ctx);
  if (isFailure(team)) return team;
  const types = await resolveTypes(args.types, team, ctx, true);
  if (isFailure(types)) return types;
  const scope = { projectId: ctx.projectId, teamId: team?.id, types: types.types };
  const now = today();
  const from = addDays(now, -days);
  const [done, wip] = await Promise.all([odata(flowCompletedQuery({ ...scope, fromSK: skOf(from) }), ctx), odata(flowInProgressQuery(scope), ctx)]);
  if (isFailure(done)) return done;
  if (isFailure(wip)) return wip;
  const times = (f: string) => done.map((r) => r[f]).filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0);
  const stats = (f: string) => {
    const v = times(f);
    return { p50: round1(percentile(v, 50) ?? 0), p85: round1(percentile(v, 85) ?? 0) };
  };
  // Weeks back from today (week 1 = the latest seven days), oldest first.
  const weeks = Math.ceil(days / 7);
  const counts = new Array<number>(weeks).fill(0);
  for (const r of done) {
    const day = dayOfSK(r.CompletedDateSK);
    if (!day) continue;
    const back = Math.floor((Date.parse(`${now}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY_MS / 7);
    if (back >= 0 && back < weeks) counts[weeks - 1 - back]++;
  }
  const weekRows = counts.map((completed, i) => ({ weekStarting: addDays(now, -7 * (weeks - i) + 1), completed }));
  const nowMs = Date.now();
  const items = wip.slice(0, OLDEST_IN_PROGRESS).flatMap((r) => {
    const id = r.WorkItemId;
    const started = Date.parse(str(r.InProgressDate));
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || Number.isNaN(started)) return [];
    return [{ id, title: clean(r.Title, 120), type: clean(r.WorkItemType, 60), state: clean(r.State, 60), ageDays: Math.floor((nowMs - started) / DAY_MS) }];
  });
  const note = [
    done.length >= COMPLETED_ROWS ? `based on the latest ${COMPLETED_ROWS} completed items` : "",
    weekRows.length > TABLE_ROWS ? `the table lists the latest ${TABLE_ROWS} weeks` : "",
    types.note ?? "",
  ].filter(Boolean);
  const payload = {
    ...(team ? { team: team.name } : {}),
    windowDays: days,
    completed: done.length,
    ...(done.length > 0 ? { cycleTimeDays: stats("CycleTimeDays"), leadTimeDays: stats("LeadTimeDays") } : {}),
    throughputPerWeek: weekRows.slice(-TABLE_ROWS),
    items,
    ...(types.types ? { types: types.types } : {}),
    ...(note.length ? { note: note.join("; ") } : {}),
  };
  const chart: InsightChart = {
    kind: "bar",
    title: "Throughput per week",
    unit: "items",
    labels: weekRows.map((w) => w.weekStarting.slice(5)),
    series: [{ name: "Completed", values: weekRows.map((w) => w.completed) }],
  };
  return ok(payload, chart);
}

export async function executeAnalyticsTool(name: string, args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  if (name === "get_velocity") return getVelocity(args, ctx);
  if (name === "get_burndown") return getBurndown(args, ctx);
  if (name === "get_flow_metrics") return getFlowMetrics(args, ctx);
  return fail("unknown tool");
}
