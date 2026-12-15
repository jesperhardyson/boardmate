import { ADO_API_VERSION } from "@boardmate/shared";
import { adoFetch } from "../ado-fetch";
// Shared by the two create routes (/wit/create-children and
// /wit/create-work-item): URLs are ALWAYS built from adoBaseUrl and a
// URL-encoded projectId, and creation uses the user's token.

const API_VERSION = ADO_API_VERSION;

/** Parent ← child link (the child's relation to the parent). */
export const PARENT_CHILD_REF_NAME = "System.LinkTypes.Hierarchy-Reverse";

export interface PatchOp {
  op: "add";
  path: string;
  value: unknown;
}

export interface CreateCtx {
  token: string;
  projectId: string;
  adoBaseUrl: string;
  fetchFn: typeof fetch;
}

/** The API URL of a work item — used as the relation's target. */
export function workItemApiUrl(adoBaseUrl: string, projectId: string, id: number): string {
  return `${adoBaseUrl}/${encodeURIComponent(projectId)}/_apis/wit/workitems/${id}`;
}

export function relationOp(rel: string, url: string): PatchOp {
  return { op: "add", path: "/relations/-", value: { rel, url } };
}

/** POSTs a new work item of `type` with JSON Patch. Throws on network errors. */
export function postNewWorkItem(ctx: CreateCtx, type: string, patch: PatchOp[]): Promise<Response> {
  return adoFetch(
    ctx.fetchFn,
    `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitems/$${encodeURIComponent(type)}?api-version=${API_VERSION}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${ctx.token}`, "Content-Type": "application/json-patch+json" },
      body: JSON.stringify(patch),
    },
  );
}
