import { ADO_API_VERSION, stripImages } from "../index";
import { parseSteps, STEPS_FIELD } from "../test-steps";
import { adoReadFetch } from "./engine/ado-fetch";
import { htmlToCompactText } from "./html-lines";
import { acceptanceFieldFor, descriptionFieldFor, type ResolveRole } from "./role-fields";

// What "Write/Improve test steps" sends to the model: the Test Case, the requirement(s) it tests,
// the titles of the requirement's other test cases and the shared steps it references.
// Everything is read with the user's token, and only items in the current project are read
// (WIQL with @project before any batch read): an item from another project never reaches the prompt.

const TESTS = "Microsoft.VSTS.Common.TestedBy-Reverse";
const TESTED_BY = "Microsoft.VSTS.Common.TestedBy-Forward";
export const MAX_REQUIREMENTS = 5;
export const MAX_SIBLINGS = 20;
export const MAX_SHARED = 10;
/** Caps per text in the prompt (data minimization). */
const MAX_TEXT = 4000;
const MAX_SHARED_TEXT = 2000;

export interface AdoReadCtx {
  token: string;
  projectId: string;
  adoBaseUrl: string;
  fetchFn: typeof fetch;
  /** Stops the reads (the dialog closed); each read also has the ADO time limit. */
  signal?: AbortSignal;
}

const projectUrl = (ctx: AdoReadCtx, path: string): string => `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/${path}`;

/** A read with the user's token: no redirects, the ADO time limit, the caller's signal and one retry on 429/503. */
function adoRead(ctx: AdoReadCtx, url: string, init: RequestInit = {}): Promise<Response> {
  return adoReadFetch(ctx.fetchFn, url, {
    ...init,
    headers: { Authorization: `Bearer ${ctx.token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    ...(ctx.signal ? { signal: ctx.signal } : {}),
  });
}

async function readJson(ctx: AdoReadCtx, label: string, url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await adoRead(ctx, url, init);
  if (!res.ok) throw new Error(`${label} responded ${res.status}`);
  return res.json();
}

/** The ids that are in the project. The ids are integers, no user text reaches the query. */
async function idsInProject(ids: number[], ctx: AdoReadCtx): Promise<Set<number>> {
  const body = await readJson(ctx, "wiql", projectUrl(ctx, `wiql?api-version=${ADO_API_VERSION}`), {
    method: "POST",
    body: JSON.stringify({ query: `SELECT [System.Id] FROM WorkItems WHERE [System.Id] IN (${ids.join(",")}) AND [System.TeamProject] = @project` }),
  });
  const items = (body as { workItems?: unknown } | null)?.workItems;
  if (!Array.isArray(items)) throw new Error("wiql returned an unexpected response");
  return new Set(items.map((w) => Number((w as { id?: unknown })?.id)).filter((n) => Number.isSafeInteger(n)));
}

export interface TestCaseContextCtx extends AdoReadCtx {
  /** The type's field reference names (null = couldn't be read). */
  typeFieldRefs: (type: string) => Promise<ReadonlySet<string> | null>;
  /** Field mapping roles for the requirements' description and acceptance criteria. */
  resolveRole?: ResolveRole;
}

export interface TestCaseContext {
  rev: number;
  title: string;
  description: string;
  stepsXml: string;
  requirements: { id: number; title: string; description: string; criteria: string; criteriaCount: number }[];
  siblings: { id: number; title: string }[];
  shared: { id: number; title: string; steps: string }[];
}

export type TestCaseRead = { kind: "ok"; context: TestCaseContext } | { kind: "not-found" } | { kind: "not-a-test-case" };

interface AdoItem {
  id?: unknown;
  rev?: unknown;
  fields?: Record<string, unknown>;
  relations?: { rel?: unknown; url?: unknown }[];
}

const str = (x: unknown): string => (typeof x === "string" ? x : "");
const text = (html: unknown, max = MAX_TEXT): string => htmlToCompactText(stripImages(str(html))).slice(0, max);

function linkedIds(item: AdoItem | undefined, rel: string): number[] {
  const out: number[] = [];
  for (const r of Array.isArray(item?.relations) ? item.relations : []) {
    if (r?.rel !== rel || typeof r.url !== "string") continue;
    const id = Number(r.url.split("/").pop());
    if (Number.isSafeInteger(id) && id > 0 && !out.includes(id)) out.push(id);
  }
  return out;
}

async function readBatch(ids: number[], body: Record<string, unknown>, ctx: AdoReadCtx): Promise<Map<number, AdoItem>> {
  const out = new Map<number, AdoItem>();
  if (ids.length === 0) return out;
  const res = await readJson(ctx, "workitemsbatch", projectUrl(ctx, `workitemsbatch?api-version=${ADO_API_VERSION}`), {
    method: "POST",
    body: JSON.stringify({ ids, ...body }),
  });
  const value = (res as { value?: unknown } | null)?.value;
  for (const it of Array.isArray(value) ? (value as AdoItem[]) : []) {
    const id = Number(it?.id);
    if (Number.isSafeInteger(id) && ids.includes(id)) out.set(id, it);
  }
  return out;
}

/**
 * The test case and what it is tested against. Throws when ADO fails, doesn't answer in time or redirects (the caller
 * tells the user Azure DevOps isn't responding).
 */
export async function readTestCaseContext(id: number, ctx: TestCaseContextCtx): Promise<TestCaseRead> {
  const res = await adoRead(ctx, projectUrl(ctx, `workitems/${id}?$expand=relations&api-version=${ADO_API_VERSION}`));
  // No access and missing are the same answer, so we don't reveal what exists.
  if (res.status === 404 || res.status === 401 || res.status === 403) return { kind: "not-found" };
  if (!res.ok) throw new Error(`workitem responded ${res.status}`);
  const item = (await res.json()) as AdoItem;
  const fields = item.fields ?? {};
  const rev = Number(item.rev);
  if (!Number.isSafeInteger(rev)) throw new Error("workitem returned an unexpected response");

  const requirementIds = linkedIds(item, TESTS).slice(0, MAX_REQUIREMENTS);
  const sharedIds = [...new Set((parseSteps(str(fields[STEPS_FIELD]))?.items ?? []).flatMap((i) => (i.kind === "shared" ? [i.ref] : [])))].slice(0, MAX_SHARED);
  const inProject = await idsInProject([id, ...requirementIds, ...sharedIds], ctx);
  if (!inProject.has(id)) return { kind: "not-found" };

  const type = str(fields["System.WorkItemType"]);
  const typeFields = await ctx.typeFieldRefs(type);
  if (!typeFields) throw new Error("the type's fields could not be read");
  if (!typeFields.has(STEPS_FIELD)) return { kind: "not-a-test-case" };

  const role = ctx.resolveRole;
  const ownDescription = await descriptionFieldFor(type, role, typeFields);

  // The requirements with their relations (for the siblings); no `fields` with `$expand`.
  const requirementItems = await readBatch(requirementIds.filter((r) => inProject.has(r)), { $expand: "Relations" }, ctx);
  const requirements: TestCaseContext["requirements"] = [];
  const siblingIds: number[] = [];
  for (const [rid, req] of requirementItems) {
    const f = req.fields ?? {};
    const rtype = str(f["System.WorkItemType"]);
    const descRef = await descriptionFieldFor(rtype, role, null);
    const acRef = await acceptanceFieldFor(rtype, role, null);
    const criteria = acRef ? text(f[acRef]) : "";
    requirements.push({
      id: rid,
      title: str(f["System.Title"]),
      description: text(f[descRef]),
      criteria,
      criteriaCount: criteria ? criteria.split("\n").length : 0,
    });
    for (const s of linkedIds(req, TESTED_BY)) if (s !== id && !siblingIds.includes(s)) siblingIds.push(s);
  }

  const candidates = siblingIds.slice(0, 200);
  const siblingsInProject = candidates.length > 0 ? await idsInProject(candidates, ctx) : new Set<number>();
  const siblingRead = siblingIds.filter((s) => siblingsInProject.has(s)).slice(0, MAX_SIBLINGS);
  const siblingItems = await readBatch(siblingRead, { fields: ["System.Id", "System.Title"] }, ctx);
  const siblings = siblingRead.flatMap((s) => {
    const it = siblingItems.get(s);
    return it ? [{ id: s, title: str(it.fields?.["System.Title"]).slice(0, 255) }] : [];
  });

  const sharedRead = sharedIds.filter((s) => inProject.has(s));
  const sharedItems = await readBatch(sharedRead, { fields: ["System.Id", "System.Title", STEPS_FIELD] }, ctx);
  const shared = sharedRead.flatMap((s) => {
    const it = sharedItems.get(s);
    if (!it) return [];
    const steps = (parseSteps(str(it.fields?.[STEPS_FIELD]))?.items ?? []).flatMap((st) => (st.kind === "step" ? [st] : []));
    const lines = steps.map((st, n) => `${n + 1}. ${st.action.replace(/\n/g, " ")}${st.expected ? ` → ${st.expected.replace(/\n/g, " ")}` : ""}`);
    return [{ id: s, title: str(it.fields?.["System.Title"]).slice(0, 255), steps: lines.join("\n").slice(0, MAX_SHARED_TEXT) }];
  });

  return {
    kind: "ok",
    context: {
      rev,
      title: str(fields["System.Title"]),
      description: text(fields[ownDescription]),
      stepsXml: str(fields[STEPS_FIELD]),
      requirements,
      siblings,
      shared,
    },
  };
}
