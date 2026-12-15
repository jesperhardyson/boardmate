import { ADO_API_VERSION } from "@boardmate/shared";
import type { FieldRole } from "@boardmate/shared/src/field-roles";
import { adoFetch } from "../ado-fetch";
import { acceptanceFieldFor, descriptionFieldFor } from "../../role-fields";
import { idsInProject } from "../workitem/related-context";
import { htmlToLines } from "../../html-lines";
import { logError } from "../../log-sink";
import type { InsightsItem } from "./rules";

export interface InsightsReaderDeps {
  adoBaseUrl: string;
  fetchFn: typeof fetch;
  /** The role's field for the type (field mapping): ref, null = the type lacks the role, undefined = unknown. */
  resolveRole: (type: string, role: FieldRole) => Promise<string | null | undefined>;
  /** The type's fields (reference names); null = could not be read. */
  typeFieldRefs: (type: string) => Promise<ReadonlySet<string> | null>;
  /** The state's category (Proposed, InProgress, Resolved, Completed, Removed); null = unknown. */
  stateCategory: (type: string, state: string) => Promise<string | null>;
  /** The type's category from type discovery (e.g. Microsoft.TaskCategory); null = unknown. */
  typeCategory: (type: string) => Promise<string | null>;
}

const REPRO_FIELD = "Microsoft.VSTS.TCM.ReproSteps";

interface AdoItem {
  id: number;
  rev: number;
  fields: Record<string, unknown>;
  relations?: { rel?: unknown; url?: unknown }[];
}

const str = (x: unknown): string => (typeof x === "string" ? x : "");

/** Linked work items: id from the relation's url (work item links only). */
function workItemRelations(relations: AdoItem["relations"]): { rel: string; id: number }[] {
  const out: { rel: string; id: number }[] = [];
  for (const r of relations ?? []) {
    const m = /\/workItems\/(\d+)$/i.exec(str(r.url));
    if (typeof r.rel === "string" && m) out.push({ rel: r.rel, id: Number(m[1]) });
  }
  return out;
}

/**
 * The work item for Insights, with the user's token and scoped to the project (the project in
 * the url). 404 = not in the project → null; other errors are thrown. Fields are looked up via roles.
 */
export async function readInsightsItem(
  projectId: string,
  id: number,
  token: string,
  _userId: string,
  deps: InsightsReaderDeps,
): Promise<InsightsItem | null> {
  // GET workitems/{id} does not filter on the project: a project-scoped WIQL decides first (like related-context).
  const ctx = { token, projectId, adoBaseUrl: deps.adoBaseUrl, fetchFn: deps.fetchFn };
  if (!(await idsInProject([id], ctx)).has(id)) return null;
  const res = await adoFetch(
    deps.fetchFn,
    `${deps.adoBaseUrl}/${encodeURIComponent(projectId)}/_apis/wit/workitems/${id}?$expand=relations&api-version=${ADO_API_VERSION}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`ADO returned ${res.status} for the work item`);
  const item = (await res.json()) as AdoItem;
  const f = item.fields;
  const type = str(f["System.WorkItemType"]);
  const typeFields = await deps.typeFieldRefs(type);
  const resolve = (t: string, role: FieldRole) => deps.resolveRole(t, role);
  // The description field (repro steps before description for bug-like types); if the type lacks it,
  // or an admin chose None for both roles → null (the field's checks do not apply, not "missing").
  const reproRole = await resolve(type, "repro");
  const noDescription = reproRole === null && (await resolve(type, "description")) === null;
  const descField = await descriptionFieldFor(type, resolve, typeFields);
  // Repro steps: the role's field, or (unknown role) the default field that pickDescriptionField chose.
  const descriptionIsRepro = reproRole !== null && descField === (reproRole ?? REPRO_FIELD);
  const description = noDescription || (typeFields && !typeFields.has(descField)) ? null : htmlToLines(str(f[descField]));
  // Unknown field list and unknown role: the default field is guessed. If it is missing on the work item we do
  // not know whether the type has the field → null, so the AC checks do not apply instead of showing "missing".
  const acField = await acceptanceFieldFor(type, resolve, typeFields);
  const acGuessed = typeFields === null && (await resolve(type, "acceptance")) === undefined;
  const acceptance = acField === null || (acGuessed && f[acField] === undefined) ? null : htmlToLines(str(f[acField]));
  // The category only steers the text in an AI check: an error gives unknown (general text), never an abort.
  const category = await deps.typeCategory(type).catch((e: unknown) => {
    logError("item-reader.ts: typeCategory", e);
    return null;
  });
  const assigned = f["System.AssignedTo"];
  const assignedTo = typeof assigned === "object" && assigned !== null ? str((assigned as { displayName?: unknown }).displayName) : str(assigned);
  return {
    id: item.id,
    rev: item.rev,
    title: str(f["System.Title"]),
    type,
    category,
    assignedTo,
    iterationPath: str(f["System.IterationPath"]),
    stateCategory: (await deps.stateCategory(type, str(f["System.State"]))) ?? "",
    description,
    descriptionIsRepro: description !== null && descriptionIsRepro,
    acceptance,
    relations: workItemRelations(item.relations),
  };
}
