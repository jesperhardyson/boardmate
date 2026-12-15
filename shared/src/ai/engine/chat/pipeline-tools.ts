import { bytesToUtf8, concatBytes } from "@boardmate/shared/src/ai/bytes";
import { ADO_API_VERSION } from "@boardmate/shared";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { stripFenceMarkers } from "@boardmate/shared/src/ai/fence";
import { adoFetch } from "../ado-fetch";
import { redactSecrets } from "../code/redact";
import { existingIds } from "./move-link-tools";
import { adoFailure, parseWorkItemId, type ToolExecContext, type ToolResult } from "./tool-common";

// Pipelines, read-only (vso.build; test results need vso.test): builds, a build's failed stages/jobs/tasks, its
// failed tests and an excerpt of a failed task's log. Every URL is project-scoped and every build is checked against
// the project. Log text and error messages are untrusted and may hold secrets: fence markers are stripped, secrets
// masked (redactSecrets) and everything capped. Response shapes follow ADO's documentation; not live-verified.

export const PIPELINE_TOOLS: ToolDefinition[] = [
  {
    name: "list_builds",
    description: "Lists the project's latest builds (newest first): number, pipeline, status/result, branch, who.",
    parameters: {
      type: "object",
      properties: {
        definition: { type: "string", description: "The pipeline's name or id" },
        branch: { type: "string" },
        status: { type: "string", enum: ["failed", "succeeded", "partiallySucceeded", "canceled", "inProgress", "all"] },
        top: { type: "integer", description: "Default 10, at most 25" },
      },
    },
  },
  {
    name: "get_build",
    description: "Gets a build: status, result, reason, branch, commit, who, failed stages/jobs/tasks (with logId) and linked work items.",
    parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
  },
  {
    name: "get_build_test_failures",
    description: "The failed tests in a build: test name and error message.",
    parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
  },
  {
    name: "get_build_log",
    description: "An excerpt (errors and the end) of a failed task's log in a build; logId from get_build, otherwise the first failed task.",
    parameters: { type: "object", properties: { id: { type: "integer" }, logId: { type: "integer" } }, required: ["id"] },
  },
];

export const PIPELINE_TOOL_NAMES: ReadonlySet<string> = new Set(PIPELINE_TOOLS.map((t) => t.name));

const API_VERSION = ADO_API_VERSION;
const TOP_DEFAULT = 10;
const TOP_MAX = 25;
const FAILED_RECORDS_CAP = 15;
const LINKED_ITEMS_CAP = 10;
const TEST_RUNS_CAP = 5;
const TEST_FAILURES_CAP = 25;
const MESSAGE_MAX = 300;
/** The log excerpt's hard cap (characters) and how many of the log's last lines are fetched. */
export const LOG_EXCERPT_MAX = 4000;
const LOG_TAIL_LINES = 200;
/** Bytes read from a log whose length ADO does not give (no lineCount → no startLine): the read stops here. */
const LOG_READ_MAX_BYTES = 256 * 1024;
const ERROR_LINES_CAP = 10;

type Failure = ToolResult & { ok: false };
const fail = (content: string): Failure => ({ ok: false, content });
const isFailure = (x: unknown): x is Failure => typeof x === "object" && x !== null && (x as { ok?: unknown }).ok === false;
const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const ok = (payload: unknown): ToolResult => ({ ok: true, content: JSON.stringify(payload) });
/** Untrusted text: no fence markers, secrets masked, one line, capped. */
const clean = (s: unknown, max = MESSAGE_MAX): string => {
  const t = redactSecrets(stripFenceMarkers(str(s))).replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const branchName = (ref: unknown) => clean(str(ref).replace(/^refs\/heads\//, ""), 200);
const api = (ctx: ToolExecContext) => `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis`;

async function get(url: string, ctx: ToolExecContext): Promise<Response> {
  return adoFetch(ctx.fetchFn, url, { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal });
}

async function getJson(url: string, ctx: ToolExecContext, notFound: string): Promise<Record<string, unknown> | Failure> {
  const res = await get(url, ctx);
  if (!res.ok) return adoFailure(res.status, notFound) as Failure;
  const body = rec(await res.json().catch(() => null));
  return Object.keys(body).length > 0 ? body : fail("unexpected response from Azure DevOps");
}

/** The build, only if it belongs to this project. */
async function projectBuild(id: number, ctx: ToolExecContext): Promise<Record<string, unknown> | Failure> {
  const b = await getJson(`${api(ctx)}/build/builds/${id}?api-version=${API_VERSION}`, ctx, `build ${id} was not found in the project`);
  if (isFailure(b)) return b;
  const project = str(rec(b.project).id);
  if (project.toLowerCase() !== ctx.projectId.toLowerCase()) return fail(`build ${id} is not in this project`);
  return b;
}

const who = (x: unknown) => clean(rec(x).displayName, 100);
const summary = (b: Record<string, unknown>) => ({
  id: b.id,
  number: clean(b.buildNumber, 100),
  pipeline: clean(rec(b.definition).name, 120),
  status: str(b.status),
  ...(str(b.result) ? { result: str(b.result) } : {}),
  branch: branchName(b.sourceBranch),
  ...(who(b.requestedFor) ? { requestedFor: who(b.requestedFor) } : {}),
  ...(str(b.finishTime) ? { finished: str(b.finishTime) } : str(b.startTime) ? { started: str(b.startTime) } : {}),
});

const RESULT_FILTERS = new Set(["failed", "succeeded", "partiallySucceeded", "canceled"]);

export async function listBuilds(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const topRaw = typeof args.top === "number" && Number.isInteger(args.top) && args.top > 0 ? args.top : TOP_DEFAULT;
  const params = [`$top=${Math.min(topRaw, TOP_MAX)}`, "queryOrder=queueTimeDescending"];
  const def = typeof args.definition === "string" ? args.definition.trim() : typeof args.definition === "number" ? String(args.definition) : "";
  if (def) {
    let defId = /^\d+$/.test(def) ? def : "";
    if (!defId) {
      const defs = await getJson(`${api(ctx)}/build/definitions?name=${encodeURIComponent(def)}&api-version=${API_VERSION}`, ctx, "no pipelines were found in the project");
      if (isFailure(defs)) return defs;
      const first = (Array.isArray(defs.value) ? defs.value : []).map(rec).find((d) => typeof d.id === "number");
      if (!first) return fail(`no pipeline named "${clean(def, 100)}" in the project`);
      defId = String(first.id);
    }
    params.push(`definitions=${defId}`);
  }
  const branch = typeof args.branch === "string" ? args.branch.trim() : "";
  if (branch) params.push(`branchName=${encodeURIComponent(branch.startsWith("refs/") ? branch : `refs/heads/${branch}`)}`);
  const status = typeof args.status === "string" ? args.status : "all";
  if (RESULT_FILTERS.has(status)) params.push(`resultFilter=${status}`);
  else if (status === "inProgress") params.push("statusFilter=inProgress");
  const body = await getJson(`${api(ctx)}/build/builds?${params.join("&")}&api-version=${API_VERSION}`, ctx, "no builds were found in the project");
  if (isFailure(body)) return body;
  if (!Array.isArray(body.value)) return fail("unexpected response from Azure DevOps");
  const builds = body.value
    .map(rec)
    .filter((b) => typeof b.id === "number" && str(rec(b.project).id).toLowerCase() === ctx.projectId.toLowerCase())
    .slice(0, TOP_MAX)
    .map(summary);
  return ok({ count: builds.length, builds });
}

interface TimelineRecord {
  type: string;
  name: string;
  result: string;
  logId?: number;
  error?: string;
}

/** The failed (or canceled) stages, jobs and tasks in timeline order, with the first error message. */
async function failedRecords(id: number, ctx: ToolExecContext): Promise<TimelineRecord[] | Failure> {
  const t = await getJson(`${api(ctx)}/build/builds/${id}/timeline?api-version=${API_VERSION}`, ctx, `build ${id} has no timeline`);
  if (isFailure(t)) return t;
  const records = (Array.isArray(t.records) ? t.records : []).map(rec);
  records.sort((a, b) => (typeof a.order === "number" && typeof b.order === "number" ? a.order - b.order : 0));
  const out: TimelineRecord[] = [];
  for (const r of records) {
    const result = str(r.result);
    if (result !== "failed" && result !== "canceled") continue;
    const type = str(r.type);
    if (type !== "Stage" && type !== "Job" && type !== "Task" && type !== "Phase") continue;
    const issue = (Array.isArray(r.issues) ? r.issues : []).map(rec).find((i) => str(i.type).toLowerCase() === "error");
    const logId = rec(r.log).id;
    out.push({
      type: type === "Phase" ? "Job" : type,
      name: clean(r.name, 120),
      result,
      ...(typeof logId === "number" && type === "Task" ? { logId } : {}),
      ...(issue ? { error: clean(issue.message) } : {}),
    });
  }
  return out;
}

export async function getBuild(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const id = parseWorkItemId(args.id);
  if (id === null) return fail("give the build's id");
  const b = await projectBuild(id, ctx);
  if (isFailure(b)) return b;
  const [failed, linked] = await Promise.all([failedRecords(id, ctx), getJson(`${api(ctx)}/build/builds/${id}/workitems?$top=${LINKED_ITEMS_CAP}&api-version=${API_VERSION}`, ctx, "no linked work items")]);
  // Linked work items only from this project (a commit may mention another project's #id).
  const linkedIds = isFailure(linked)
    ? []
    : (Array.isArray(linked.value) ? linked.value : []).map((w) => parseWorkItemId(rec(w).id)).filter((x): x is number => x !== null).slice(0, LINKED_ITEMS_CAP);
  const inProject = linkedIds.length > 0 ? await existingIds(linkedIds, ctx) : new Set<number>();
  const payload: Record<string, unknown> = {
    ...summary(b),
    reason: str(b.reason),
    ...(str(b.sourceVersion) ? { commit: str(b.sourceVersion).slice(0, 12) } : {}),
    ...(inProject instanceof Set ? { linkedWorkItems: linkedIds.filter((x) => inProject.has(x)) } : {}),
  };
  if (isFailure(failed)) payload.timeline = "the timeline could not be read";
  else if (failed.length > 0) {
    payload.failed = failed.slice(0, FAILED_RECORDS_CAP);
    if (failed.length > FAILED_RECORDS_CAP) payload.moreFailed = failed.length - FAILED_RECORDS_CAP;
  }
  return ok(payload);
}

export async function getBuildTestFailures(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const id = parseWorkItemId(args.id);
  if (id === null) return fail("give the build's id");
  const b = await projectBuild(id, ctx);
  if (isFailure(b)) return b;
  const buildUri = encodeURIComponent(`vstfs:///Build/Build/${id}`);
  const runs = await getJson(`${api(ctx)}/test/runs?buildUri=${buildUri}&api-version=${API_VERSION}`, ctx, `no test runs were found for build ${id}`);
  if (isFailure(runs)) return runs;
  const runIds = (Array.isArray(runs.value) ? runs.value : []).map((r) => rec(r).id).filter((x): x is number => typeof x === "number");
  if (runIds.length === 0) return ok({ build: id, failures: [], note: "the build has no test runs" });
  const failures: Record<string, unknown>[] = [];
  let more = runIds.length > TEST_RUNS_CAP;
  for (const runId of runIds.slice(0, TEST_RUNS_CAP)) {
    if (failures.length >= TEST_FAILURES_CAP) {
      more = true;
      break;
    }
    const res = await getJson(`${api(ctx)}/test/Runs/${runId}/results?outcomes=Failed&$top=${TEST_FAILURES_CAP}&api-version=${API_VERSION}`, ctx, "no test results");
    if (isFailure(res)) return res;
    for (const r of (Array.isArray(res.value) ? res.value : []).map(rec)) {
      if (failures.length >= TEST_FAILURES_CAP) {
        more = true;
        break;
      }
      failures.push({
        test: clean(r.testCaseTitle || r.automatedTestName, 200),
        ...(str(r.errorMessage) ? { error: clean(r.errorMessage) } : {}),
        ...(str(r.stackTrace) ? { stack: clean(str(r.stackTrace).split("\n").slice(0, 3).join(" | "), 300) } : {}),
      });
    }
  }
  return ok({ build: id, count: failures.length, failures, ...(more ? { moreAvailable: true } : {}) });
}

/** Log lines without ADO's timestamp prefix ("2026-10-28T12:00:00.1234567Z "). */
const stripStamp = (line: string) => line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s/, "");

/** The excerpt: the error lines first, then the end of the log; secrets masked, never more than LOG_EXCERPT_MAX. */
export function logExcerpt(text: string, max = LOG_EXCERPT_MAX): string {
  const lines = redactSecrets(stripFenceMarkers(text)).split(/\r?\n/).map(stripStamp).filter((l) => l.trim() !== "");
  const errors = lines.filter((l) => /##\[error\]|\berror\b/i.test(l)).slice(-ERROR_LINES_CAP).map((l) => l.slice(0, 300));
  const head = errors.length > 0 ? `Errors:\n${errors.join("\n")}\n\nEnd of the log:\n` : "";
  const budget = Math.max(0, max - head.length);
  const tail: string[] = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].slice(0, 300);
    if (used + line.length + 1 > budget) break;
    tail.unshift(line);
    used += line.length + 1;
  }
  return `${head}${tail.join("\n")}`.slice(0, max);
}

/** A response's text, read until `maxBytes` (the rest is never downloaded); `partial` when the cap was hit. */
async function readTextCapped(res: Response, maxBytes: number): Promise<{ text: string; partial: boolean }> {
  if (!res.body) {
    const text = await res.text().catch(() => "");
    return { text: text.slice(0, maxBytes), partial: text.length > maxBytes };
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let partial = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
      if (total >= maxBytes) {
        partial = true;
        await reader.cancel().catch(() => {});
        break;
      }
    }
  } catch {
    // A broken stream: keep what was read.
  }
  return { text: bytesToUtf8(concatBytes(chunks).subarray(0, maxBytes)), partial };
}

export async function getBuildLog(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const id = parseWorkItemId(args.id);
  if (id === null) return fail("give the build's id");
  const b = await projectBuild(id, ctx);
  if (isFailure(b)) return b;
  let logId = args.logId === undefined ? null : parseWorkItemId(args.logId);
  if (args.logId !== undefined && logId === null) return fail("invalid logId");
  let task = "";
  if (logId === null) {
    const failed = await failedRecords(id, ctx);
    if (isFailure(failed)) return failed;
    const first = failed.find((r) => r.logId !== undefined);
    if (!first) return fail(`build ${id} has no failed task with a log`);
    logId = first.logId!;
    task = first.name;
  }
  // The log's length first, so only its end is downloaded (logs can be megabytes).
  const logs = await getJson(`${api(ctx)}/build/builds/${id}/logs?api-version=${API_VERSION}`, ctx, `build ${id} has no logs`);
  if (isFailure(logs)) return logs;
  const meta = (Array.isArray(logs.value) ? logs.value : []).map(rec).find((l) => l.id === logId);
  if (!meta) return fail(`log ${logId} was not found in build ${id}`);
  const lineCount = typeof meta.lineCount === "number" ? meta.lineCount : 0;
  const startLine = Math.max(1, lineCount - LOG_TAIL_LINES);
  const res = await get(`${api(ctx)}/build/builds/${id}/logs/${logId}?startLine=${startLine}&api-version=${API_VERSION}`, ctx);
  if (!res.ok) return adoFailure(res.status, `log ${logId} was not found in build ${id}`);
  // Without a lineCount the whole log would come back: only its first LOG_READ_MAX_BYTES are read, and of those the
  // last LOG_TAIL_LINES lines are kept (a partial read's last line may be cut and is dropped).
  const read = await readTextCapped(res, LOG_READ_MAX_BYTES);
  const lines = read.text.split(/\r?\n/);
  if (read.partial) lines.pop();
  const text = lines.slice(-LOG_TAIL_LINES - 1).join("\n");
  return ok({
    build: id,
    logId,
    ...(task ? { task } : {}),
    ...(startLine > 1 ? { fromLine: startLine } : {}),
    ...(read.partial ? { partial: true } : {}),
    excerpt: logExcerpt(text),
  });
}

export function executePipelineTool(name: string, args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  switch (name) {
    case "list_builds":
      return listBuilds(args, ctx);
    case "get_build":
      return getBuild(args, ctx);
    case "get_build_test_failures":
      return getBuildTestFailures(args, ctx);
    case "get_build_log":
      return getBuildLog(args, ctx);
    default:
      return Promise.resolve(fail("unknown tool"));
  }
}
