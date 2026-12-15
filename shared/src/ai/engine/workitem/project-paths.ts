import { ADO_API_VERSION } from "@boardmate/shared";
import { AdoUnavailableError } from "./parent-context";
import { sweepExpired } from "./user-cache";
import { scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";
import { adoFetch } from "../ado-fetch";

// The project's iteration and area paths, for checking suggested
// iterations/areas. Classification nodes are read with the user's token
// (vso.work_write is enough for reading). The response shape is based on ADO's
// documentation and is not live-verified — parsing is defensive.

export type PathKind = "iteration" | "area";

const API_VERSION = ADO_API_VERSION;
const TTL_MS = 5 * 60_000;
/** ADO's maximum tree depth for classification nodes. */
const TREE_DEPTH = 14;
/** At most this many paths per kind (guard against huge trees). */
const MAX_PATHS = 5000;

const GROUP_SEGMENT: Record<PathKind, string> = { iteration: "Iteration", area: "Area" };
const STRUCTURE: Record<PathKind, string> = { iteration: "iterations", area: "areas" };

/** ADO gives `\Project\Iteration\Sprint 5`; the fields and WIQL use
 * `Project\Sprint 5`. Removes the leading `\` and the group segment right after
 * the project name. */
export function normalizeNodePath(raw: string, kind: PathKind): string {
  const parts = raw.replace(/^\\+/, "").split("\\").filter(Boolean);
  if (parts[1] === GROUP_SEGMENT[kind]) parts.splice(1, 1);
  return parts.join("\\");
}

interface Node {
  name?: unknown;
  path?: unknown;
  children?: unknown;
}

function flatten(node: Node, kind: PathKind, out: string[]): void {
  if (out.length >= MAX_PATHS) return;
  const raw = typeof node.path === "string" ? node.path : typeof node.name === "string" ? node.name : "";
  const path = normalizeNodePath(raw, kind);
  if (path) out.push(path);
  if (!Array.isArray(node.children)) return;
  for (const child of node.children) {
    if (typeof child === "object" && child !== null) flatten(child as Node, kind, out);
  }
}

export interface PathsFetchArgs {
  adoBaseUrl: string;
  projectId: string;
  token: string;
  fetchFn: typeof fetch;
}

/**
 * All paths of one kind, in tree order (root first). Non-ok response →
 * AdoUnavailableError; unexpected shape → Error (never an empty list that would
 * make every path look invalid).
 */
export async function fetchProjectPaths(args: PathsFetchArgs, kind: PathKind): Promise<string[]> {
  const res = await adoFetch(
    args.fetchFn,
    `${args.adoBaseUrl}/${encodeURIComponent(args.projectId)}/_apis/wit/classificationnodes/${STRUCTURE[kind]}?$depth=${TREE_DEPTH}&api-version=${API_VERSION}`,
    { headers: { Authorization: `Bearer ${args.token}` } },
  );
  if (!res.ok) throw new AdoUnavailableError(res.status);
  const body: unknown = await res.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new Error("unexpected response for paths");
  const out: string[] = [];
  flatten(body as Node, kind, out);
  if (out.length === 0) throw new Error("unexpected response for paths");
  return out;
}

export interface ProjectPathsDeps {
  fetchFn: typeof fetch;
  now?: () => number;
}

/**
 * The paths per org, user, project and kind, cached for 5 minutes (scopeKey) —
 * always fetched with the user's OWN token from the caller's org. Errors are not cached.
 */
export class ProjectPathsService {
  private readonly now: () => number;
  /** Key: scopeKey(caller, projectId, kind). Readable for tests (the sweep). */
  readonly cache = new Map<ScopedKey, { expires: number; paths: string[] }>();

  constructor(private readonly deps: ProjectPathsDeps) {
    this.now = deps.now ?? Date.now;
  }

  async forProject(projectId: string, caller: AdoCaller, kind: PathKind): Promise<string[]> {
    const now = this.now();
    const key = scopeKey(caller, projectId, kind);
    const cached = this.cache.get(key);
    if (cached && cached.expires > now) return cached.paths;
    const paths = await fetchProjectPaths({ adoBaseUrl: caller.ado.ado, projectId, token: caller.token, fetchFn: this.deps.fetchFn }, kind);
    sweepExpired(this.cache, now, (e) => e.expires);
    this.cache.set(key, { expires: now + TTL_MS, paths });
    return paths;
  }

  /** Clears the user's paths for the project (both kinds), e.g. after
   * an iteration or area has been created. */
  invalidate(projectId: string, caller: Pick<AdoCaller, "org" | "userId">): void {
    for (const kind of ["iteration", "area"] as const) this.cache.delete(scopeKey(caller, projectId, kind));
  }
}
