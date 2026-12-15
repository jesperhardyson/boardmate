import { ADO_API_VERSION, ADO_API_VERSION_COMMENTS } from "@boardmate/shared";
import { adoFetch } from "../ado-fetch";
import { logError } from "../../log-sink";
import type { AnalyzeInput } from "./analyze-prompt";
import { htmlToLines } from "../../html-lines";
import { idsInProject } from "../workitem/related-context";
import type { InsightsItem } from "./rules";

const MAX_COMMENTS = 30;
const MAX_LINKED = 20;

const str = (x: unknown): string => (typeof x === "string" ? x : "");

async function json(fetchFn: typeof fetch, url: string, token: string): Promise<unknown> {
  const res = await adoFetch(fetchFn, url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`ADO returned ${res.status}`);
  return res.json();
}

/**
 * The input for the AI analysis: the work item's comments (newest first, at most 30) and the titles of
 * linked work items (at most 20), in the project and with the user's token. Errors → empty lists.
 */
export async function readInsightsContext(
  projectId: string,
  item: InsightsItem,
  token: string,
  deps: { adoBaseUrl: string; fetchFn: typeof fetch },
): Promise<Pick<AnalyzeInput, "comments" | "linked">> {
  const base = `${deps.adoBaseUrl}/${encodeURIComponent(projectId)}/_apis/wit`;
  let comments: AnalyzeInput["comments"] = [];
  try {
    const body = (await json(deps.fetchFn, `${base}/workItems/${item.id}/comments?$top=${MAX_COMMENTS}&order=desc&api-version=${ADO_API_VERSION_COMMENTS}`, token)) as {
      comments?: unknown;
    };
    const list = Array.isArray(body?.comments) ? (body.comments as Record<string, unknown>[]) : [];
    comments = list
      .filter((c) => typeof c === "object" && c !== null && typeof c.id === "number")
      .map((c) => ({
        id: c.id as number,
        author: str((c.createdBy as { displayName?: unknown } | undefined)?.displayName),
        date: str(c.createdDate),
        text: htmlToLines(str(c.text)),
      }))
      // Safety net: we do not trust that order=desc is honored.
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
      .slice(0, MAX_COMMENTS);
  } catch (e) {
    logError("insights: comments", e);
  }
  let linked: AnalyzeInput["linked"] = [];
  const linkedIds = [...new Set(item.relations.map((r) => r.id))].slice(0, MAX_LINKED);
  if (linkedIds.length > 0) {
    try {
      // Only linked work items in the project; a deleted or unreadable work item must not break the others.
      const inProject = await idsInProject(linkedIds, { token, projectId, adoBaseUrl: deps.adoBaseUrl, fetchFn: deps.fetchFn });
      const ids = linkedIds.filter((id) => inProject.has(id));
      const res = ids.length
        ? await adoFetch(deps.fetchFn, `${base}/workitemsbatch?api-version=${ADO_API_VERSION}`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ ids, fields: ["System.Title", "System.WorkItemType"], errorPolicy: "Omit" }),
          })
        : null;
      if (res && !res.ok) throw new Error(`ADO returned ${res.status}`);
      const body = (res ? await res.json() : {}) as { value?: unknown };
      const list = Array.isArray(body?.value) ? (body.value as ({ id?: unknown; fields?: Record<string, unknown> } | null)[]) : [];
      linked = list
        .filter((w): w is { id: number; fields?: Record<string, unknown> } => !!w && typeof w.id === "number")
        .map((w) => ({ id: w.id as number, title: str(w.fields?.["System.Title"]), type: str(w.fields?.["System.WorkItemType"]) }));
    } catch (e) {
      logError("insights: linked work items", e);
    }
  }
  return { comments, linked };
}
