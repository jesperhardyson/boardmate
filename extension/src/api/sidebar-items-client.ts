import { ADO_API_VERSION } from "@boardmate/shared/src/ado-api";
import { MAX_SELECTED_ITEMS } from "@boardmate/shared/src/dto";

// The Boardmate sidebar's reads: the work items it opened on (header, project check, the chat's context pill)
// and the parent's title. With the user's own token, straight to ADO; no AI is involved.

export interface SidebarItemsDeps {
  adoBaseUrl: string;
  getToken: () => Promise<string>;
  fetchFn?: typeof fetch;
}

/** A work item as the sidebar shows it. */
export interface SidebarItem {
  id: number;
  title: string;
  type: string;
  state: string;
  /** The iteration path's last segment ("" = unknown). */
  iteration: string;
  /** The work item's project NAME (System.TeamProject): the current-project rule compares it. */
  project: string;
  parentId?: number;
  /** The number of children (Hierarchy-Forward links). */
  children: number;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");

// ADO's hierarchy link types (the same as LINK_RELS in shared/batch-proposals.ts — not imported: that module would pull
// the chat's proposal helpers into the sidebar's startup script as a chunk of their own).
const PARENT = "System.LinkTypes.Hierarchy-Reverse";
const CHILD = "System.LinkTypes.Hierarchy-Forward";

/** The target work item's id from a relation URL (".../workItems/47"). */
function targetId(url: unknown): number | undefined {
  const m = typeof url === "string" ? /\/workItems\/(\d{1,9})$/i.exec(url) : null;
  return m ? Number(m[1]) : undefined;
}

/** One work item from ADO's response; null when the shape is wrong (or errorPolicy=omit gave null). */
export function toSidebarItem(raw: unknown): SidebarItem | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as { id?: unknown; fields?: Record<string, unknown>; relations?: unknown };
  if (typeof o.id !== "number" || !Number.isSafeInteger(o.id) || o.id <= 0) return null;
  const f = o.fields ?? {};
  const relations = Array.isArray(o.relations) ? (o.relations as { rel?: unknown; url?: unknown }[]) : [];
  const parentId = targetId(relations.find((r) => r?.rel === PARENT)?.url);
  return {
    id: o.id,
    title: text(f["System.Title"]),
    type: text(f["System.WorkItemType"]),
    state: text(f["System.State"]),
    iteration: text(f["System.IterationPath"]).split("\\").pop() ?? "",
    project: text(f["System.TeamProject"]),
    ...(parentId ? { parentId } : {}),
    children: relations.filter((r) => r?.rel === CHILD).length,
  };
}

/** GET with the user's token in the header; a redirect throws (the token is never sent on). */
async function get(deps: SidebarItemsDeps, query: string): Promise<unknown[]> {
  const token = await deps.getToken();
  const res = await (deps.fetchFn ?? fetch)(`${deps.adoBaseUrl}/_apis/wit/workitems?${query}&errorPolicy=omit&api-version=${ADO_API_VERSION}`, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
  });
  if (!res.ok) throw new Error(`Azure DevOps answered ${res.status}`);
  const body = (await res.json()) as { value?: unknown };
  return Array.isArray(body?.value) ? body.value : [];
}

/**
 * The work items (at most MAX_SELECTED_ITEMS), in the order asked for. The org-level endpoint, so a work item in
 * another project is read too — and the caller refuses it by `project`. One the user can't read (or a deleted one)
 * is left out (errorPolicy=omit). An HTTP error throws.
 */
export async function readSidebarItems(ids: readonly number[], deps: SidebarItemsDeps): Promise<SidebarItem[]> {
  const wanted = ids.slice(0, MAX_SELECTED_ITEMS);
  if (wanted.length === 0) return [];
  const items = (await get(deps, `ids=${wanted.join(",")}&$expand=relations`)).map(toSidebarItem).filter((x): x is SidebarItem => x !== null);
  return wanted.map((id) => items.find((x) => x.id === id)).filter((x): x is SidebarItem => !!x);
}

/**
 * The parent's title for the header's "under #47 Title"; any error → "" (the header shows only the id). The org-level
 * read also answers for a parent in another project: its title is never shown (the current-project rule), nor when
 * either project is unknown.
 */
export async function readTitle(id: number, project: string, deps: SidebarItemsDeps): Promise<string> {
  try {
    const [raw] = await get(deps, `ids=${id}&fields=System.Title,System.TeamProject`);
    const f = (raw as { fields?: Record<string, unknown> } | undefined)?.fields;
    const here = project.trim().toLowerCase();
    return here && text(f?.["System.TeamProject"]).trim().toLowerCase() === here ? text(f?.["System.Title"]) : "";
  } catch {
    return "";
  }
}
