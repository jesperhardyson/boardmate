import {
  ADO_API_VERSION,
  ADO_API_VERSION_COMMENTS,
  MAX_CHILDREN,
  MAX_COMMENTS,
  type WorkItemRef,
} from "@boardmate/shared";
import { adoFetch } from "../ado-fetch";
import { logError } from "@boardmate/shared/src/ai/log-sink";
import { stripHtml } from "../chat/query-tools";

// Parent, children and comments for the template variables. Same pattern
// as the chat's get_work_item/get_related_items/get_work_item_comments:
// the user's token, the project id encoded in the URL and a project-scoped WIQL
// (`@project`) as an existence check, since GET workitems/{id} does not filter
// on the project. The context is an extra: an error gives an empty value and a log line
// with only the status, never content.

export interface RelatedValues {
  parent?: string;
  children?: string;
  comments?: string;
  /** The template's pinned wiki pages, already capped; added to the input even without {{wiki}}. */
  wiki?: string;
}

export type RelatedVariable = keyof RelatedValues;

export interface RelatedContextCtx {
  token: string;
  projectId: string;
  adoBaseUrl: string;
  fetchFn: typeof fetch;
}

const PARENT_LINK = "System.LinkTypes.Hierarchy-Reverse";
const CHILD_LINK = "System.LinkTypes.Hierarchy-Forward";

interface AdoItem {
  id?: unknown;
  fields?: Record<string, unknown>;
  relations?: { rel?: unknown; url?: unknown }[];
}

interface AdoComment {
  text?: unknown;
  createdDate?: unknown;
  createdBy?: { displayName?: unknown } | null;
}

const str = (x: unknown): string => (typeof x === "string" ? x : "");

function idFromUrl(url: unknown): number | null {
  if (typeof url !== "string") return null;
  const n = Number(url.split("/").pop());
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function projectUrl(ctx: RelatedContextCtx, path: string): string {
  return `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/${path}`;
}

/** ADO answered with an error status (readJson): callers that must tell "no access" from an outage read `status`. */
export class AdoStatusError extends Error {
  constructor(label: string, readonly status: number) {
    super(`${label} responded ${status}`);
    this.name = "AdoStatusError";
  }
}

export async function readJson(ctx: RelatedContextCtx, label: string, url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await adoFetch(ctx.fetchFn, url, {
    ...init,
    headers: { Authorization: `Bearer ${ctx.token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
  });
  if (!res.ok) throw new AdoStatusError(label, res.status);
  return res.json();
}

/** The ids that are in the project. The ids are integers, no user text reaches the query. */
export async function idsInProject(ids: number[], ctx: RelatedContextCtx): Promise<Set<number>> {
  const body = await readJson(ctx, "wiql", projectUrl(ctx, `wiql?api-version=${ADO_API_VERSION}`), {
    method: "POST",
    body: JSON.stringify({
      query: `SELECT [System.Id] FROM WorkItems WHERE [System.Id] IN (${ids.join(",")}) AND [System.TeamProject] = @project`,
    }),
  });
  const items = (body as { workItems?: unknown } | null)?.workItems;
  if (!Array.isArray(items)) throw new Error("wiql returned an unexpected response");
  return new Set(items.map((w) => Number((w as { id?: unknown })?.id)).filter((n) => Number.isSafeInteger(n)));
}

async function readItems(ids: number[], withDescription: boolean, ctx: RelatedContextCtx): Promise<Map<number, Record<string, unknown>>> {
  const fields = ["System.Id", "System.Title", "System.WorkItemType", "System.State"];
  if (withDescription) fields.push("System.Description");
  const body = await readJson(ctx, "workitemsbatch", projectUrl(ctx, `workitemsbatch?api-version=${ADO_API_VERSION}`), {
    method: "POST",
    body: JSON.stringify({ ids, fields }),
  });
  const value = (body as { value?: unknown } | null)?.value;
  const out = new Map<number, Record<string, unknown>>();
  if (Array.isArray(value)) {
    for (const it of value as AdoItem[]) {
      const id = Number(it?.id);
      if (Number.isSafeInteger(id)) out.set(id, it.fields ?? {});
    }
  }
  return out;
}

function parentText(f: Record<string, unknown>): string {
  return [
    `Type: ${str(f["System.WorkItemType"])}`,
    `Title: ${str(f["System.Title"])}`,
    `Description: ${stripHtml(str(f["System.Description"]))}`,
  ].join("\n");
}

const childLine = (f: Record<string, unknown>): string =>
  `- ${str(f["System.WorkItemType"])}: ${str(f["System.Title"])} (${str(f["System.State"])})`;

async function readComments(id: number, ctx: RelatedContextCtx): Promise<string> {
  const body = await readJson(
    ctx,
    "comments",
    projectUrl(ctx, `workItems/${id}/comments?$top=${MAX_COMMENTS}&order=desc&api-version=${ADO_API_VERSION_COMMENTS}`),
  );
  const raw = (body as { comments?: unknown } | null)?.comments;
  const list = Array.isArray(raw) ? (raw as AdoComment[]).filter((c) => typeof c === "object" && c !== null) : [];
  // The sort is a safety net: we don't trust that order=desc is honored.
  return list
    .map((c) => ({ author: str(c.createdBy?.displayName), date: str(c.createdDate), text: stripHtml(str(c.text)) }))
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    .slice(0, MAX_COMMENTS)
    .map((c) => `${c.author || "Unknown"} (${c.date.slice(0, 10)}):\n${c.text}`)
    .join("\n\n");
}

/**
 * Fetches the related values the template uses. Every requested variable gets
 * a value (empty if missing or unreadable); others are not fetched.
 */
export async function fetchRelatedContext(
  workItemId: number,
  need: readonly RelatedVariable[],
  ctx: RelatedContextCtx,
): Promise<RelatedValues> {
  const wants = new Set(need);
  const out: RelatedValues = {};
  for (const v of wants) out[v] = "";
  if (wants.size === 0 || !Number.isSafeInteger(workItemId) || workItemId <= 0) return out;

  const wantsParent = wants.has("parent");
  const wantsChildren = wants.has("children");
  let parentId: number | null = null;
  let childIds: number[] = [];
  let inProject: Set<number>;
  try {
    if (wantsParent || wantsChildren) {
      const item = (await readJson(
        ctx,
        "workitem",
        projectUrl(ctx, `workitems/${workItemId}?$expand=relations&api-version=${ADO_API_VERSION}`),
      )) as AdoItem | null;
      const relations = Array.isArray(item?.relations) ? item.relations : [];
      if (wantsParent) parentId = idFromUrl(relations.find((r) => r?.rel === PARENT_LINK)?.url);
      if (wantsChildren) {
        childIds = relations
          .filter((r) => r?.rel === CHILD_LINK)
          .map((r) => idFromUrl(r.url))
          .filter((n): n is number => n !== null)
          .slice(0, MAX_CHILDREN);
      }
    }
    inProject = await idsInProject([workItemId, ...(parentId ? [parentId] : []), ...childIds], ctx);
  } catch (e) {
    logError("related-context: work item lookup", e);
    return out;
  }
  if (!inProject.has(workItemId)) return out;

  const tree = async () => {
    const parent = parentId !== null && inProject.has(parentId) ? parentId : null;
    const children = childIds.filter((id) => inProject.has(id));
    if (parent === null && children.length === 0) return;
    try {
      const items = await readItems([...(parent ? [parent] : []), ...children], wantsParent, ctx);
      if (parent !== null && items.has(parent)) out.parent = parentText(items.get(parent) ?? {});
      if (wantsChildren) {
        out.children = children
          .map((id) => items.get(id))
          .filter((f): f is Record<string, unknown> => f !== undefined)
          .map(childLine)
          .join("\n");
      }
    } catch (e) {
      logError("related-context: parent/children", e);
    }
  };
  const comments = async () => {
    if (!wants.has("comments")) return;
    try {
      out.comments = await readComments(workItemId, ctx);
    } catch (e) {
      logError("related-context: comments", e);
    }
  };
  await Promise.all([tree(), comments()]);
  return out;
}

/** How many existing children "Break down work item" reads to avoid duplicates. */
export const MAX_EXISTING_CHILDREN = 50;

/**
 * The work item's existing children (Hierarchy-Forward) with id, type, title and state,
 * at most MAX_EXISTING_CHILDREN, in relation order. Only children in the project are
 * included. The context is an extra: an error or a work item outside the project gives [].
 */
export async function fetchChildren(workItemId: number, ctx: RelatedContextCtx): Promise<WorkItemRef[]> {
  if (!Number.isSafeInteger(workItemId) || workItemId <= 0) return [];
  try {
    const item = (await readJson(
      ctx,
      "workitem",
      projectUrl(ctx, `workitems/${workItemId}?$expand=relations&api-version=${ADO_API_VERSION}`),
    )) as AdoItem | null;
    const relations = Array.isArray(item?.relations) ? item.relations : [];
    const childIds = relations
      .filter((r) => r?.rel === CHILD_LINK)
      .map((r) => idFromUrl(r.url))
      .filter((n): n is number => n !== null)
      .slice(0, MAX_EXISTING_CHILDREN);
    if (childIds.length === 0) return [];
    const inProject = await idsInProject([workItemId, ...childIds], ctx);
    if (!inProject.has(workItemId)) return [];
    const children = childIds.filter((id) => inProject.has(id));
    if (children.length === 0) return [];
    const items = await readItems(children, false, ctx);
    return children
      .filter((id) => items.has(id))
      .map((id) => {
        const f = items.get(id) ?? {};
        return { id, type: str(f["System.WorkItemType"]), title: str(f["System.Title"]), state: str(f["System.State"]) };
      });
  } catch (e) {
    logError("related-context: existing children", e);
    return [];
  }
}
