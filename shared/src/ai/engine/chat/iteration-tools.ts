import { ADO_API_VERSION } from "@boardmate/shared";
import { adoFailure, escapeWiqlString, type ToolExecContext, type ToolResult } from "./tool-common";
import { NO_SPRINT_MESSAGE, parseIterations, resolveIterationKeyword, type AdoIteration } from "./iteration-resolve";
import { adoReadFetch, EVENTUAL_READ } from "../ado-fetch";

// The response shapes for teamsettings/iterations, wiql, workitemsbatch and
// classificationnodes below are built from ADO's documentation and are
// not live-verified against a real organization. All parsing is therefore
// defensive: an unexpected shape gives an empty list/explanation, never a crash.

const API_VERSION = ADO_API_VERSION;
const SUMMARY_ID_CAP = 200;
const BATCH_CHUNK = 200;
const ITERATIONS_BACK = 3;
const ITERATIONS_FORWARD = 3;
/** Fallback when ADO's state categories are missing for the type/state. */
const CLOSED_STATES_FALLBACK = new Set(["Closed", "Done", "Removed"]);
/** State categories that count as closed in the sprint summary. */
const CLOSED_CATEGORIES = new Set(["Completed", "Removed"]);

type StateCategories = ReadonlyMap<string, Readonly<Record<string, string>>>;

/** The project's state categories; error → null (the fallback applies). */
async function loadStateCategories(ctx: ToolExecContext): Promise<StateCategories | null> {
  try {
    return (await ctx.listStateCategories?.()) ?? null;
  } catch {
    return null;
  }
}

/** Closed = category Completed/Removed; no category for type+state → the fallback list. */
function isClosed(type: string, state: string, categories: StateCategories | null): boolean {
  const category = categories?.get(type)?.[state];
  return category !== undefined ? CLOSED_CATEGORIES.has(category) : CLOSED_STATES_FALLBACK.has(state);
}

const authHeaders = (ctx: ToolExecContext) => ({ Authorization: `Bearer ${ctx.token}` });
const ok = (payload: unknown): ToolResult => ({ ok: true, content: JSON.stringify(payload) });
const str = (x: unknown): string => (typeof x === "string" ? x : "");

export async function listIterations(ctx: ToolExecContext): Promise<ToolResult> {
  const res = await adoReadFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/work/teamsettings/iterations?api-version=${API_VERSION}`,
    { headers: authHeaders(ctx) },
  );
  if (!res.ok) return adoFailure(res.status, "iterations not found in the project");
  const all = parseIterations(await res.json().catch(() => null));
  if (!all) {
    return ok({ iterations: [], note: "unexpected response from Azure DevOps — could not read the iterations" });
  }
  const frameOf = (i: AdoIteration) => str(i.attributes?.timeFrame);
  const past = all.filter((i) => frameOf(i) === "past").slice(-ITERATIONS_BACK);
  const current = all.filter((i) => frameOf(i) === "current");
  const future = all.filter((i) => frameOf(i) === "future").slice(0, ITERATIONS_FORWARD);
  const iterations = [...past, ...current, ...future].map((i) => ({
    name: str(i.name),
    path: str(i.path),
    startDate: str(i.attributes?.startDate),
    finishDate: str(i.attributes?.finishDate),
    timeFrame: frameOf(i),
  }));
  return ok({ iterations });
}

const UNEXPECTED_SUMMARY: ToolResult = {
  ok: false,
  content: "unexpected response from Azure DevOps — could not summarize the iteration",
};

function increment(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

export async function getIterationSummary(iteration: string, ctx: ToolExecContext): Promise<ToolResult> {
  let path = iteration;
  if (iteration.trim().toLowerCase() === "current") {
    const resolved = await resolveIterationKeyword("current", ctx);
    if (resolved === null) return { ok: false, content: NO_SPRINT_MESSAGE.current };
    if (typeof resolved !== "string") return resolved;
    path = resolved;
  }

  const query =
    "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project " +
    `AND [System.IterationPath] UNDER '${escapeWiqlString(path)}'`;
  const wiqlRes = await adoReadFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/wiql?$top=${SUMMARY_ID_CAP + 1}&api-version=${API_VERSION}`,
    {
      method: "POST",
      // A summary may be slightly stale: the read replica.
      headers: { ...authHeaders(ctx), "Content-Type": "application/json", ...EVENTUAL_READ },
      body: JSON.stringify({ query }),
    },
  );
  if (!wiqlRes.ok) return adoFailure(wiqlRes.status, "the iteration was not found in the project");
  const wiqlBody = (await wiqlRes.json().catch(() => null)) as { workItems?: unknown } | null;
  // An unknown shape must never look like an empty sprint (ok:true, total 0).
  if (!Array.isArray(wiqlBody?.workItems)) return UNEXPECTED_SUMMARY;
  const allIds = (wiqlBody.workItems as unknown[])
    .map((w) => (typeof w === "object" && w !== null ? (w as { id?: unknown }).id : undefined))
    .filter((n): n is number => typeof n === "number");
  const truncated = allIds.length > SUMMARY_ID_CAP;
  const ids = allIds.slice(0, SUMMARY_ID_CAP);

  const categories = await loadStateCategories(ctx);
  const byState: Record<string, number> = {};
  const byType: Record<string, number> = {};
  let notClosed = 0;
  for (let i = 0; i < ids.length; i += BATCH_CHUNK) {
    const batchRes = await adoReadFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitemsbatch?api-version=${API_VERSION}`,
      {
        method: "POST",
        headers: { ...authHeaders(ctx), "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: ids.slice(i, i + BATCH_CHUNK),
          fields: ["System.Id", "System.WorkItemType", "System.State"],
        }),
      },
    );
    if (!batchRes.ok) return adoFailure(batchRes.status, "could not fetch the iteration's items");
    const batchBody = (await batchRes.json().catch(() => null)) as {
      value?: { fields?: Record<string, unknown> }[];
    } | null;
    if (!Array.isArray(batchBody?.value)) return UNEXPECTED_SUMMARY;
    for (const item of batchBody.value) {
      const state = str(item.fields?.["System.State"]) || "unknown";
      const type = str(item.fields?.["System.WorkItemType"]) || "unknown";
      increment(byState, state);
      increment(byType, type);
      if (!isClosed(type, state, categories)) notClosed++;
    }
  }

  const total = Object.values(byState).reduce((a, b) => a + b, 0);
  const payload: Record<string, unknown> = { iteration: path, total, byState, byType, notClosed };
  if (truncated) payload.truncated = true;
  return ok(payload);
}

interface ClassificationNode {
  name?: unknown;
  path?: unknown;
  children?: unknown;
}

/** ADO gives paths like `\Project\Area\Web`; WIQL's AreaPath uses
 * `Project\Web`. Not live-verified — normalizes defensively: removes the leading
 * `\` and an `Area` segment right after the project name if present. */
function normalizeAreaPath(raw: string): string {
  const parts = raw.replace(/^\\+/, "").split("\\").filter(Boolean);
  if (parts[1] === "Area") parts.splice(1, 1);
  return parts.join("\\");
}

function flattenAreas(node: ClassificationNode, out: string[]): void {
  const path = normalizeAreaPath(str(node.path) || str(node.name));
  if (path) out.push(path);
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      if (typeof child === "object" && child !== null) flattenAreas(child as ClassificationNode, out);
    }
  }
}

export async function listAreas(ctx: ToolExecContext): Promise<ToolResult> {
  const res = await adoReadFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/classificationnodes/areas?$depth=2&api-version=${API_VERSION}`,
    { headers: authHeaders(ctx) },
  );
  if (!res.ok) return adoFailure(res.status, "areas not found in the project");
  const body = await res.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return ok({ areas: [], note: "unexpected response from Azure DevOps — could not read the areas" });
  }
  const areas: string[] = [];
  flattenAreas(body as ClassificationNode, areas);
  return ok({ areas });
}
