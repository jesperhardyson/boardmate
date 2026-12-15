import { ADO_API_VERSION } from "@boardmate/shared";
import { MAX_SUITE_CASES, suiteNameError, type TestCasesProposal, type TestSuiteProposal } from "@boardmate/shared/src/reach";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { stripFenceMarkers } from "@boardmate/shared/src/ai/fence";
import { adoFetch } from "../ado-fetch";
import { existingIds, PROPOSAL_SHOWN } from "./move-link-tools";
import { adoFailure, parseWorkItemId, SUMMARY_FIELDS, type ToolExecContext, type ToolResult } from "./tool-common";

// Test plans (testplan API, api-version 7.0, the user's token, project-scoped URLs). Reads: plans, a plan's suite
// tree and a suite's test cases, paged internally via the x-ms-continuationtoken header with page caps (the model
// never sees a token). Proposals: add existing test cases to a suite and create a static suite — validated here,
// written by the hub's card after approval. Response shapes follow ADO's documentation; not live-verified.

export const TEST_PLAN_TOOLS: ToolDefinition[] = [
  {
    name: "list_test_plans",
    description: "Lists the project's active test plans: id, name, iteration, root suite.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "get_test_suites",
    description: "A test plan's suites as a tree: id, name, type (static, query-based, requirement-based).",
    parameters: { type: "object", properties: { planId: { type: "integer" } }, required: ["planId"] },
  },
  {
    name: "list_test_cases",
    description: "Lists the test cases in a suite.",
    parameters: {
      type: "object",
      properties: { planId: { type: "integer" }, suiteId: { type: "integer" } },
      required: ["planId", "suiteId"],
    },
  },
  {
    name: "propose_add_test_cases_to_suite",
    description:
      `Drafts adding existing test cases (work item ids, at most ${MAX_SUITE_CASES}) to a static suite. Writes NOTHING: the user approves.`,
    parameters: {
      type: "object",
      properties: { planId: { type: "integer" }, suiteId: { type: "integer" }, ids: { type: "array", items: { type: "integer" } } },
      required: ["planId", "suiteId", "ids"],
    },
  },
  {
    name: "propose_create_test_suite",
    description: "Drafts a new static test suite under a suite in a plan (the root suite for the top level). Writes NOTHING: the user approves.",
    parameters: {
      type: "object",
      properties: { planId: { type: "integer" }, parentSuiteId: { type: "integer" }, name: { type: "string" } },
      required: ["planId", "parentSuiteId", "name"],
    },
  },
];

export const TEST_PLAN_TOOL_NAMES: ReadonlySet<string> = new Set(TEST_PLAN_TOOLS.map((t) => t.name));

const API_VERSION = ADO_API_VERSION;
/** Pages per list and rows per list (the model gets at most this many). */
const MAX_PAGES = 3;
const PLAN_CAP = 50;
const SUITE_CAP = 150;
const CASE_CAP = 100;
const NAME_MAX = 120;

type Failure = ToolResult & { ok: false };
const fail = (content: string): Failure => ({ ok: false, content });
const isFailure = (x: unknown): x is Failure => typeof x === "object" && x !== null && (x as { ok?: unknown }).ok === false;
const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const clean = (s: unknown, max = NAME_MAX) => {
  const t = stripFenceMarkers(str(s)).replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const ok = (payload: unknown): ToolResult => ({ ok: true, content: JSON.stringify(payload) });
const testplan = (ctx: ToolExecContext) => `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/testplan`;

/** GET with the user's token; follows x-ms-continuationtoken up to MAX_PAGES pages or `cap` rows. */
async function getPaged(url: string, ctx: ToolExecContext, notFound: string, cap: number): Promise<{ rows: unknown[]; more: boolean } | Failure> {
  const rows: unknown[] = [];
  let token: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const sep = url.includes("?") ? "&" : "?";
    const res = await adoFetch(ctx.fetchFn, token ? `${url}${sep}continuationToken=${encodeURIComponent(token)}` : url, {
      headers: { Authorization: `Bearer ${ctx.token}` },
      signal: ctx.signal,
    });
    if (!res.ok) return adoFailure(res.status, notFound) as Failure;
    const value = rec(await res.json().catch(() => null)).value;
    if (!Array.isArray(value)) return fail("unexpected response from Azure DevOps");
    rows.push(...value);
    token = res.headers?.get?.("x-ms-continuationtoken") ?? null;
    if (!token || rows.length >= cap) break;
  }
  return { rows: rows.slice(0, cap), more: rows.length > cap || token !== null };
}

async function getOne(url: string, ctx: ToolExecContext, notFound: string): Promise<Record<string, unknown> | Failure> {
  const res = await adoFetch(ctx.fetchFn, url, { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal });
  if (!res.ok) return adoFailure(res.status, notFound) as Failure;
  const body = rec(await res.json().catch(() => null));
  return Object.keys(body).length > 0 ? body : fail("unexpected response from Azure DevOps");
}

/** A project reference that names another project, or none at all → refused (fail closed; the URL is
 * project-scoped, this is a second guard). */
const foreign = (project: unknown, ctx: ToolExecContext): boolean => {
  const id = str(rec(project).id);
  return id === "" || id.toLowerCase() !== ctx.projectId.toLowerCase();
};

/** A name as the model and the duplicate check see it: cleaned like `clean`, case-insensitive. */
const nameKey = (s: unknown) => clean(s).toLowerCase();

const SUITE_TYPES: Record<string, string> = {
  staticTestSuite: "static",
  dynamicTestSuite: "query-based",
  requirementTestSuite: "requirement-based",
};
const suiteType = (raw: unknown): string => SUITE_TYPES[str(raw)] ?? (clean(raw) || "unknown");

async function getPlan(planId: number, ctx: ToolExecContext): Promise<Record<string, unknown> | Failure> {
  const plan = await getOne(`${testplan(ctx)}/plans/${planId}?api-version=${API_VERSION}`, ctx, `test plan ${planId} was not found in the project`);
  if (isFailure(plan)) return plan;
  return foreign(plan.project, ctx) ? fail(`test plan ${planId} is not in this project`) : plan;
}

interface Suite {
  id: number;
  name: string;
  type: string;
  parent: number | null;
}

async function listSuites(planId: number, ctx: ToolExecContext): Promise<{ suites: Suite[]; more: boolean } | Failure> {
  const r = await getPaged(`${testplan(ctx)}/Plans/${planId}/suites?api-version=${API_VERSION}`, ctx, `test plan ${planId} was not found in the project`, SUITE_CAP);
  if (isFailure(r)) return r;
  const suites: Suite[] = [];
  for (const s of r.rows.map(rec)) {
    if (typeof s.id !== "number") continue;
    const parent = rec(s.parentSuite).id;
    suites.push({ id: s.id, name: clean(s.name), type: suiteType(s.suiteType), parent: typeof parent === "number" ? parent : null });
  }
  return { suites, more: r.more };
}

export async function listTestPlans(ctx: ToolExecContext): Promise<ToolResult> {
  const r = await getPaged(`${testplan(ctx)}/plans?filterActivePlans=true&includePlanDetails=true&api-version=${API_VERSION}`, ctx, "no test plans were found in the project", PLAN_CAP);
  if (isFailure(r)) return r;
  const plans = r.rows
    .map(rec)
    .filter((p) => typeof p.id === "number" && !foreign(p.project, ctx))
    .map((p) => ({
      id: p.id,
      name: clean(p.name),
      ...(str(p.iteration) ? { iteration: clean(p.iteration, 200) } : {}),
      ...(typeof rec(p.rootSuite).id === "number" ? { rootSuiteId: rec(p.rootSuite).id } : {}),
      ...(str(p.state) ? { state: clean(p.state) } : {}),
    }));
  return ok({ plans, ...(r.more ? { moreAvailable: true } : {}) });
}

export async function getTestSuites(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const planId = parseWorkItemId(args.planId);
  if (planId === null) return fail("give planId");
  const plan = await getPlan(planId, ctx);
  if (isFailure(plan)) return plan;
  const r = await listSuites(planId, ctx);
  if (isFailure(r)) return r;
  // A compact tree: one line per suite, indented by depth ("id name [type]").
  const children = new Map<number | null, Suite[]>();
  const known = new Set(r.suites.map((s) => s.id));
  for (const s of r.suites) {
    const key = s.parent !== null && known.has(s.parent) ? s.parent : null;
    children.set(key, [...(children.get(key) ?? []), s]);
  }
  const lines: string[] = [];
  const walk = (parent: number | null, depth: number) => {
    for (const s of children.get(parent) ?? []) {
      if (depth > 12) continue;
      lines.push(`${"  ".repeat(depth)}${s.id} ${s.name} [${s.type}]`);
      walk(s.id, depth + 1);
    }
  };
  walk(null, 0);
  return ok({ plan: clean(plan.name), planId, suites: lines.join("\n"), ...(r.more ? { moreAvailable: true } : {}) });
}

/** Ids, titles and states of a suite's test cases (the testplan API's TestCase list). */
async function suiteCases(planId: number, suiteId: number, ctx: ToolExecContext): Promise<{ items: { id: number; title: string; state?: string }[]; more: boolean } | Failure> {
  const r = await getPaged(
    `${testplan(ctx)}/Plans/${planId}/Suites/${suiteId}/TestCase?api-version=${API_VERSION}`,
    ctx,
    `suite ${suiteId} was not found in test plan ${planId}`,
    CASE_CAP,
  );
  if (isFailure(r)) return r;
  const items: { id: number; title: string; state?: string }[] = [];
  for (const row of r.rows.map(rec)) {
    const wi = rec(row.workItem);
    if (typeof wi.id !== "number") continue;
    // workItemFields: [{ "System.State": "Ready" }, …]
    const fields = Object.assign({}, ...(Array.isArray(wi.workItemFields) ? wi.workItemFields.map(rec) : [])) as Record<string, unknown>;
    const state = clean(fields["System.State"]);
    items.push({ id: wi.id, title: clean(wi.name, 200), ...(state ? { state } : {}) });
  }
  return { items, more: r.more };
}

/** A suite of this plan in this project; one of another plan or project (or without either) is "not found" and
 * nothing about it is returned. */
async function getSuite(planId: number, suiteId: number, ctx: ToolExecContext): Promise<Record<string, unknown> | Failure> {
  const notFound = `suite ${suiteId} was not found in test plan ${planId}`;
  const suite = await getOne(`${testplan(ctx)}/Plans/${planId}/suites/${suiteId}?api-version=${API_VERSION}`, ctx, notFound);
  if (isFailure(suite)) return suite;
  return rec(suite.plan).id !== planId || foreign(suite.project, ctx) ? fail(notFound) : suite;
}

export async function listTestCases(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const planId = parseWorkItemId(args.planId);
  const suiteId = parseWorkItemId(args.suiteId);
  if (planId === null || suiteId === null) return fail("give planId and suiteId");
  const plan = await getPlan(planId, ctx);
  if (isFailure(plan)) return plan;
  const suite = await getSuite(planId, suiteId, ctx);
  if (isFailure(suite)) return suite;
  const r = await suiteCases(planId, suiteId, ctx);
  if (isFailure(r)) return r;
  return ok({ planId, suiteId, count: r.items.length, items: r.items, ...(r.more ? { moreAvailable: true } : {}) });
}

/** The ids (in the project) whose type is in the test case category: a project-scoped WIQL with IN GROUP. */
async function testCaseIds(ids: readonly number[], ctx: ToolExecContext): Promise<Set<number> | Failure> {
  const res = await adoFetch(ctx.fetchFn, `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/wiql?api-version=${API_VERSION}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      query:
        `SELECT [System.Id] FROM WorkItems WHERE [System.Id] IN (${ids.join(", ")}) AND [System.TeamProject] = @project ` +
        "AND [System.WorkItemType] IN GROUP 'Microsoft.TestCaseCategory'",
    }),
    signal: ctx.signal,
  });
  if (!res.ok) return adoFailure(res.status, "the test cases were not found in the project") as Failure;
  const items = rec(await res.json().catch(() => null)).workItems;
  if (!Array.isArray(items)) return fail("unexpected response from Azure DevOps — could not check the test cases");
  return new Set(items.map((w) => rec(w).id).filter((id): id is number => typeof id === "number" && ids.includes(id)));
}

/** Titles from one workitemsbatch (the ids are already checked in the project). */
async function titles(ids: readonly number[], ctx: ToolExecContext): Promise<Map<number, string> | Failure> {
  const res = await adoFetch(ctx.fetchFn, `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitemsbatch?api-version=${API_VERSION}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ids, fields: SUMMARY_FIELDS, errorPolicy: "omit" }),
    signal: ctx.signal,
  });
  if (!res.ok) return adoFailure(res.status, "the test cases could not be read") as Failure;
  const out = new Map<number, string>();
  for (const it of (rec(await res.json().catch(() => null)).value as unknown[] | undefined) ?? []) {
    const r = rec(it);
    if (typeof r.id === "number") out.set(r.id, clean(rec(r.fields)["System.Title"], 255));
  }
  return out;
}

const hashList = (ids: readonly number[]) => ids.map((id) => `#${id}`).join(", ");

export async function proposeAddTestCases(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const planId = parseWorkItemId(args.planId);
  const suiteId = parseWorkItemId(args.suiteId);
  if (planId === null || suiteId === null) return fail("give planId and suiteId");
  if (!Array.isArray(args.ids) || args.ids.length === 0) return fail("give the test cases' work item ids (ids)");
  const parsed = args.ids.map(parseWorkItemId);
  if (parsed.some((id) => id === null)) return fail("ids must be work item ids");
  const ids = [...new Set(parsed as number[])];
  if (ids.length > MAX_SUITE_CASES) return fail(`at most ${MAX_SUITE_CASES} test cases per suggestion — split the request`);

  const plan = await getPlan(planId, ctx);
  if (isFailure(plan)) return plan;
  const suite = await getSuite(planId, suiteId, ctx);
  if (isFailure(suite)) return suite;
  if (str(suite.suiteType) === "dynamicTestSuite") return fail(`suite ${suiteId} is query-based — test cases can only be added to a static or requirement-based suite`);

  const inProject = await existingIds(ids, ctx);
  if (!(inProject instanceof Set)) return inProject;
  const foreignIds = ids.filter((id) => !inProject.has(id));
  if (foreignIds.length > 0) return { ok: false, content: `${hashList(foreignIds)} is not in this project — only work items in the current project can be used`, foreignIds };
  const cases = await testCaseIds(ids, ctx);
  if (isFailure(cases)) return cases;
  const notCases = ids.filter((id) => !cases.has(id));
  if (notCases.length > 0) return fail(`${hashList(notCases)} is not a test case — only work items in the test case category can be added`);

  const present = await suiteCases(planId, suiteId, ctx);
  if (isFailure(present)) return present;
  // A capped list cannot prove a case is absent: refused rather than proposing cases that may be there already.
  if (present.more) return fail("This suite has too many test cases to check for duplicates here — add them in Test Plans");
  const already = new Set(present.items.map((c) => c.id));
  const fresh = ids.filter((id) => !already.has(id));
  if (fresh.length === 0) return fail(`all of them are already in the suite ${clean(suite.name)}`);
  const names = await titles(fresh, ctx);
  if (isFailure(names)) return names;
  const testCasesProposal: TestCasesProposal = {
    planId,
    planName: clean(plan.name) || `Plan ${planId}`,
    suiteId,
    suiteName: clean(suite.name) || `Suite ${suiteId}`,
    items: fresh.map((id) => ({ id, title: names.get(id) ?? "" })),
  };
  const skipped = ids.filter((id) => already.has(id));
  return {
    ok: true,
    content: PROPOSAL_SHOWN + (skipped.length > 0 ? ` (already in the suite and left out: ${hashList(skipped)})` : ""),
    testCasesProposal,
  };
}

export async function proposeCreateTestSuite(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const planId = parseWorkItemId(args.planId);
  const parentSuiteId = parseWorkItemId(args.parentSuiteId);
  if (planId === null || parentSuiteId === null) return fail("give planId and parentSuiteId");
  const nameError = suiteNameError(args.name);
  if (nameError) return fail(nameError);
  const name = (args.name as string).trim();
  const plan = await getPlan(planId, ctx);
  if (isFailure(plan)) return plan;
  const r = await listSuites(planId, ctx);
  if (isFailure(r)) return r;
  // A capped list can neither prove the parent missing nor the name free.
  if (r.more) return fail("This test plan has too many suites to check the parent and duplicates here — create the suite in Test Plans");
  const parent = r.suites.find((s) => s.id === parentSuiteId);
  if (!parent) return fail(`suite ${parentSuiteId} was not found in test plan ${planId} — use get_test_suites`);
  if (parent.type !== "static") return fail(`suite ${parentSuiteId} is ${parent.type} — new suites can only be created under a static suite`);
  if (r.suites.some((s) => s.parent === parentSuiteId && nameKey(s.name) === nameKey(name))) {
    return fail(`a suite named "${name}" already exists under ${parent.name}`);
  }
  const testSuiteProposal: TestSuiteProposal = {
    planId,
    planName: clean(plan.name) || `Plan ${planId}`,
    parentSuiteId,
    parentName: parent.name || `Suite ${parentSuiteId}`,
    name,
  };
  return { ok: true, content: PROPOSAL_SHOWN, testSuiteProposal };
}

export function executeTestPlanTool(name: string, args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  switch (name) {
    case "list_test_plans":
      return listTestPlans(ctx);
    case "get_test_suites":
      return getTestSuites(args, ctx);
    case "list_test_cases":
      return listTestCases(args, ctx);
    case "propose_add_test_cases_to_suite":
      return proposeAddTestCases(args, ctx);
    case "propose_create_test_suite":
      return proposeCreateTestSuite(args, ctx);
    default:
      return Promise.resolve(fail("unknown tool"));
  }
}
