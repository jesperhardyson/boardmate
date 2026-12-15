import { ADO_API_VERSION } from "@boardmate/shared";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { stripFenceMarkers } from "@boardmate/shared/src/ai/fence";
import { adoFetch } from "../ado-fetch";
import { parseIterations } from "./iteration-resolve";
import { adoFailure, escapeWiqlString, type ToolExecContext, type ToolResult } from "./tool-common";

// get_sprint_capacity: the default team's capacity for a sprint (per member and activity, personal and team days
// off) compared with the remaining work assigned in the sprint. Read-only, the user's token, project-scoped URLs
// (without a team segment ADO uses the project's default team, like list_iterations).
// Response shapes (capacities in 7.0: { teamMembers, totalCapacityPerDay, totalDaysOff }; older: { value }),
// teamdaysoff ({ daysOff }) and teamsettings ({ workingDays }) follow ADO's documentation; not live-verified.

export const GET_SPRINT_CAPACITY_TOOL: ToolDefinition = {
  name: "get_sprint_capacity",
  description:
    "Sprint capacity per person (hours, activities, days off) vs. remaining work: 'are we overbooked?', 'who has room?'.",
  parameters: {
    type: "object",
    properties: { iteration: { type: "string", description: "'current' or an iteration path" } },
    required: ["iteration"],
  },
};

const API_VERSION = ADO_API_VERSION;
const REMAINING_WORK = "Microsoft.VSTS.Scheduling.RemainingWork";
/** At most this many work items with remaining work are summed. */
const ID_CAP = 200;
/** At most this many members are listed (the most loaded first). */
const MEMBER_CAP = 30;
const DAY_MS = 86_400_000;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DEFAULT_WORKING_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"];

const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
/** Untrusted ADO text (names, activities): no fence markers, one line, capped. */
const clean = (s: string) => stripFenceMarkers(s).replace(/\s+/g, " ").trim().slice(0, 100);
const round = (n: number) => Math.round(n * 10) / 10;
/** "2026-10-01T00:00:00Z" → the UTC day number, or null. */
const dayOf = (s: unknown): number | null => {
  const t = Date.parse(str(s));
  return Number.isNaN(t) ? null : Math.floor(t / DAY_MS);
};

interface Range {
  from: number;
  to: number;
}
function ranges(list: unknown): Range[] {
  const out: Range[] = [];
  for (const d of Array.isArray(list) ? list : []) {
    const from = dayOf(rec(d).start);
    const to = dayOf(rec(d).end);
    if (from !== null && to !== null && to >= from) out.push({ from, to });
  }
  return out;
}
const inRanges = (day: number, rs: readonly Range[]) => rs.some((r) => day >= r.from && day <= r.to);

const auth = (ctx: ToolExecContext) => ({ Authorization: `Bearer ${ctx.token}` });
const get = (url: string, ctx: ToolExecContext) => adoFetch(ctx.fetchFn, url, { headers: auth(ctx), signal: ctx.signal });
const json = async (res: Response): Promise<Record<string, unknown>> => rec(await res.json().catch(() => null));

/** The path without the classification group, lowercase (the same comparison as iteration-resolve). */
function pathKey(path: string): string {
  const parts = path.split("\\").map((p) => p.trim()).filter(Boolean);
  const without = parts.length > 2 && parts[1].toLowerCase() === "iteration" ? [parts[0], ...parts.slice(2)] : parts;
  return without.join("\\").toLowerCase();
}

interface Remaining {
  byPerson: Map<string, number>;
  unassigned: number;
  truncated: boolean;
}

/** Remaining work per assignee (display name) in the sprint, and the unassigned rest. */
async function remainingWork(path: string, ctx: ToolExecContext): Promise<Remaining | ToolResult> {
  const base = `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit`;
  const headers = { ...auth(ctx), "Content-Type": "application/json" };
  const wiql = await adoFetch(ctx.fetchFn, `${base}/wiql?$top=${ID_CAP + 1}&api-version=${API_VERSION}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query:
        "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project " +
        `AND [System.IterationPath] UNDER '${escapeWiqlString(path)}' AND [${REMAINING_WORK}] > 0`,
    }),
    signal: ctx.signal,
  });
  if (!wiql.ok) return adoFailure(wiql.status, "the sprint's work items were not found");
  const list = (await json(wiql)).workItems;
  if (!Array.isArray(list)) return { ok: false, content: "unexpected response from Azure DevOps — could not read the sprint's work" };
  const ids = list.map((w) => rec(w).id).filter((id): id is number => typeof id === "number");
  const out: Remaining = { byPerson: new Map(), unassigned: 0, truncated: ids.length > ID_CAP };
  if (ids.length === 0) return out;
  const batch = await adoFetch(ctx.fetchFn, `${base}/workitemsbatch?api-version=${API_VERSION}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ids: ids.slice(0, ID_CAP), fields: ["System.Id", "System.AssignedTo", REMAINING_WORK], errorPolicy: "omit" }),
    signal: ctx.signal,
  });
  if (!batch.ok) return adoFailure(batch.status, "the sprint's work items could not be read");
  const value = (await json(batch)).value;
  for (const it of Array.isArray(value) ? value : []) {
    const f = rec(rec(it).fields);
    const hours = num(f[REMAINING_WORK]);
    const who = f["System.AssignedTo"];
    const person = clean(typeof who === "string" ? who.replace(/\s*<[^>]*>$/, "") : str(rec(who).displayName));
    if (person) out.byPerson.set(person, (out.byPerson.get(person) ?? 0) + hours);
    else out.unassigned += hours;
  }
  return out;
}

export async function getSprintCapacity(args: Record<string, unknown>, ctx: ToolExecContext, now: () => number = Date.now): Promise<ToolResult> {
  const wanted = typeof args.iteration === "string" ? args.iteration.trim() : "";
  if (!wanted) return { ok: false, content: "give which iteration ('current' or a path)" };
  const work = `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/work/teamsettings`;
  const res = await get(`${work}/iterations?api-version=${API_VERSION}`, ctx);
  if (!res.ok) return adoFailure(res.status, "iterations not found in the project");
  const list = parseIterations(await res.json().catch(() => null)) ?? [];
  const sprint =
    wanted.toLowerCase() === "current"
      ? list.find((i) => str(i.attributes?.timeFrame).toLowerCase() === "current")
      : list.find((i) => pathKey(str(i.path)) === pathKey(wanted)) ??
        (wanted.includes("\\") ? undefined : list.find((i) => str(i.name).toLowerCase() === wanted.toLowerCase()));
  const sprintId = str(rec(sprint).id);
  if (!sprint || !sprintId) {
    return {
      ok: false,
      content:
        wanted.toLowerCase() === "current"
          ? "the team has no current sprint right now"
          : `"${wanted}" is not one of the team's sprints — use list_iterations for valid paths`,
    };
  }
  const path = str(sprint.path);
  const start = dayOf(sprint.attributes?.startDate);
  const finish = dayOf(sprint.attributes?.finishDate);
  const it = `${work}/iterations/${encodeURIComponent(sprintId)}`;
  const [capRes, offRes, settingsRes, remaining] = await Promise.all([
    get(`${it}/capacities?api-version=${API_VERSION}`, ctx),
    get(`${it}/teamdaysoff?api-version=${API_VERSION}`, ctx),
    get(`${work}?api-version=${API_VERSION}`, ctx),
    remainingWork(path, ctx),
  ]);
  if (!capRes.ok) return adoFailure(capRes.status, "the sprint's capacity was not found");
  if ("ok" in remaining) return remaining;
  const capBody = await json(capRes);
  const members = Array.isArray(capBody.teamMembers) ? capBody.teamMembers : Array.isArray(capBody.value) ? capBody.value : [];
  const teamOff = offRes.ok ? ranges((await json(offRes)).daysOff) : [];
  const workingRaw = settingsRes.ok ? (await json(settingsRes)).workingDays : undefined;
  const working = new Set(
    (Array.isArray(workingRaw) && workingRaw.length > 0 ? workingRaw : DEFAULT_WORKING_DAYS).map((d) =>
      typeof d === "number" ? WEEKDAYS[d] : str(d).toLowerCase(),
    ),
  );

  // Working days left: from today (or the start, if later) to the finish, minus non-working days and team days off.
  const today = Math.floor(now() / DAY_MS);
  const from = start === null ? today : Math.max(start, today);
  const days: number[] = [];
  if (finish !== null) {
    for (let d = from; d <= finish && days.length < 366; d++) {
      if (working.has(WEEKDAYS[new Date(d * DAY_MS).getUTCDay()]) && !inRanges(d, teamOff)) days.push(d);
    }
  }

  const rows: { name: string; perDay: number; activities: string; daysOff: number; capacity: number; remaining: number }[] = [];
  const seen = new Set<string>();
  for (const m of members) {
    const r = rec(m);
    const person = clean(str(rec(r.teamMember).displayName));
    if (!person) continue;
    const acts = (Array.isArray(r.activities) ? r.activities : []).map(rec).filter((a) => num(a.capacityPerDay) > 0);
    const perDay = acts.reduce((sum, a) => sum + num(a.capacityPerDay), 0);
    const off = ranges(r.daysOff);
    const available = days.filter((d) => !inRanges(d, off)).length;
    seen.add(person);
    rows.push({
      name: person,
      perDay: round(perDay),
      activities: acts.map((a) => `${clean(str(a.name)) || "Unassigned"} ${round(num(a.capacityPerDay))}h/day`).join(", "),
      daysOff: days.length - available,
      capacity: round(perDay * available),
      remaining: round(remaining.byPerson.get(person) ?? 0),
    });
  }
  // Work assigned to someone without capacity in the sprint.
  for (const [person, hours] of remaining.byPerson) {
    if (!seen.has(person)) rows.push({ name: person, perDay: 0, activities: "", daysOff: 0, capacity: 0, remaining: round(hours) });
  }
  rows.sort((a, b) => b.remaining - b.capacity - (a.remaining - a.capacity));
  const capacity = round(rows.reduce((s, r) => s + r.capacity, 0));
  const assigned = round(rows.reduce((s, r) => s + r.remaining, 0));
  const payload: Record<string, unknown> = {
    iteration: path,
    workingDaysLeft: days.length,
    teamDaysOff: teamOff.length,
    capacityHours: capacity,
    remainingWorkHours: round(assigned + remaining.unassigned),
    unassignedRemainingWork: round(remaining.unassigned),
    members: rows.slice(0, MEMBER_CAP).map((r) => ({
      name: r.name,
      ...(r.activities ? { activities: r.activities } : {}),
      ...(r.daysOff > 0 ? { daysOff: r.daysOff } : {}),
      capacityHours: r.capacity,
      remainingWork: r.remaining,
      ...(r.remaining > r.capacity ? { overBy: round(r.remaining - r.capacity) } : {}),
    })),
  };
  if (rows.length > MEMBER_CAP) payload.moreMembers = rows.length - MEMBER_CAP;
  const notes = [
    ...(members.length === 0 ? ["no capacity is set for this sprint in the team's settings"] : []),
    ...(remaining.truncated ? [`remaining work summed for the first ${ID_CAP} work items only`] : []),
  ];
  if (notes.length > 0) payload.note = notes.join("; ");
  return { ok: true, content: JSON.stringify(payload) };
}
