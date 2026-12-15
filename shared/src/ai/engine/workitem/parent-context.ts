import { ADO_API_VERSION, stripImages } from "@boardmate/shared";
import { adoFetch } from "../ado-fetch";
import { htmlToCompactText } from "@boardmate/shared/src/ai/html-lines";
import { AdoStatusError, idsInProject } from "./related-context";

const API_VERSION = ADO_API_VERSION;

export interface ParentContent {
  title: string;
  description: string;
  type: string;
  /** The parent's area and iteration (the children inherit them); missing when the field is empty. */
  areaPath?: string;
  iterationPath?: string;
}

export interface ParentContentCtx {
  token: string;
  projectId: string;
  adoBaseUrl: string;
  fetchFn: typeof fetch;
  /** Fields to read the description from, in order (field mapping roles); missing = System.Description. */
  descriptionRefs?: string[];
}

/** ADO returned something other than "not found"/"no access" (5xx, 429…) —
 * a transient platform error, not a sign that the work item is missing. */
export class AdoUnavailableError extends Error {
  constructor(readonly status: number) {
    super(`Azure DevOps returned ${status}`);
    this.name = "AdoUnavailableError";
  }
}

/**
 * Fetches the parent's title/description/type with the calling user's own
 * token — this IS the "extended Context service" M3 requires (§8.3), unlike
 * M2's shallow `summarize()` in chat/tools.ts.
 */
export async function fetchParentContent(
  parentId: number,
  ctx: ParentContentCtx,
): Promise<ParentContent | null> {
  // GET workitems/{id} answers for the whole organization, so the parent must first be found by a project-scoped
  // WIQL (owner decision 2026-10-27): a parent in another project is treated like a missing one and never read.
  if (!(await parentInProject(parentId, ctx))) return null;
  const res = await adoFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitems/${parentId}?api-version=${API_VERSION}`,
    { headers: { Authorization: `Bearer ${ctx.token}` } },
  );
  // 404 and 401/403 are treated the same (null) — so we don't reveal whether a work item
  // the user has no access to exists. Everything else is an ADO error.
  if (res.status === 404 || res.status === 401 || res.status === 403) return null;
  if (!res.ok) throw new AdoUnavailableError(res.status);
  const item = (await res.json()) as { fields?: Record<string, unknown> };
  const fields = item.fields ?? {};
  return {
    title: String(fields["System.Title"] ?? ""),
    // Field mapping roles (repro steps, description) first; the first non-empty wins.
    // Images are stripped: the child generator must never get an image URL. Compact text, not ADO's HTML (tokens).
    description: htmlToCompactText(stripImages(
      String(
        (ctx.descriptionRefs ?? []).map((r) => fields[r]).find((v) => typeof v === "string" && v.trim() !== "") ??
          fields["System.Description"] ??
          "",
      ),
    )),
    type: String(fields["System.WorkItemType"] ?? ""),
    ...nonEmpty("areaPath", fields["System.AreaPath"]),
    ...nonEmpty("iterationPath", fields["System.IterationPath"]),
  };
}

/**
 * True when the work item is in the request's project (project-scoped WIQL, the user's token). No access (401/403/404)
 * is false, like a missing work item; any other error status throws AdoUnavailableError, a network error is rethrown.
 */
export async function parentInProject(parentId: number, ctx: Pick<ParentContentCtx, "token" | "projectId" | "adoBaseUrl" | "fetchFn">): Promise<boolean> {
  try {
    return (await idsInProject([parentId], ctx)).has(parentId);
  } catch (e) {
    if (!(e instanceof AdoStatusError)) throw e;
    if (e.status === 404 || e.status === 401 || e.status === 403) return false;
    throw new AdoUnavailableError(e.status);
  }
}

function nonEmpty<K extends string>(key: K, value: unknown): Partial<Record<K, string>> {
  return typeof value === "string" && value.trim() !== "" ? ({ [key]: value } as Record<K, string>) : {};
}
