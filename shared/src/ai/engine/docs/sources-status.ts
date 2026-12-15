import { ADO_API_VERSION, type DocSourcesStatus, type SourceStatus } from "@boardmate/shared";
import { scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";
import { adoFetch } from "../ado-fetch";
import { sweepExpired } from "../workitem/user-cache";

// The settings' source status, read in the browser with the user's own token from the organization's hosts.

const TTL_MS = 5 * 60_000;
const SEARCH_MISSING = new Set([404, 501, 503]);
const NOT_APPROVED = new Set([401, 403]);

export interface DocSourcesServiceDeps {
  fetchFn: typeof fetch;
  now?: () => number;
}

type Kind = "wiki" | "repoDocs";

/**
 * Status for wiki and repo documentation per project: first a list with
 * the user's token (401/403 = the scope is not approved yet), then a minimal
 * search that shows whether the Search service exists (404/501/503 = simple search).
 * Only the status is cached, per org, user and project (scopeKey) for 5 minutes, never content.
 * 5xx, other errors and network errors give "unavailable" and are not cached.
 */
export class DocSourcesStatusService {
  private readonly now: () => number;
  readonly cache = new Map<ScopedKey, { expires: number; status: SourceStatus }>();

  constructor(private readonly deps: DocSourcesServiceDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Never throws. adoDocs is set by the caller (the index belongs to the process, not the project). */
  async forProject(projectId: string, caller: AdoCaller): Promise<DocSourcesStatus> {
    const [wiki, repoDocs] = await Promise.all([
      this.statusOf("wiki", projectId, caller),
      this.statusOf("repoDocs", projectId, caller),
    ]);
    return { wiki, repoDocs, adoDocs: "unavailable" };
  }

  private async statusOf(kind: Kind, projectId: string, caller: AdoCaller): Promise<SourceStatus> {
    const key = scopeKey(caller, projectId, kind);
    const now = this.now();
    const cached = this.cache.get(key);
    if (cached && cached.expires > now) return cached.status;

    let status: SourceStatus;
    try {
      status = await this.probe(kind, projectId, caller);
    } catch {
      return "unavailable";
    }
    if (status !== "unavailable") {
      sweepExpired(this.cache, now, (e) => e.expires);
      this.cache.set(key, { expires: now + TTL_MS, status });
    }
    return status;
  }

  private async probe(kind: Kind, projectId: string, caller: AdoCaller): Promise<SourceStatus> {
    const { fetchFn } = this.deps;
    const { ado: adoBaseUrl, search: searchBaseUrl } = caller.ado;
    const project = encodeURIComponent(projectId);
    const headers = { Authorization: `Bearer ${caller.token}` };

    const listUrl =
      kind === "wiki"
        ? `${adoBaseUrl}/${project}/_apis/wiki/wikis?api-version=${ADO_API_VERSION}`
        : `${adoBaseUrl}/${project}/_apis/git/repositories?$top=1&api-version=${ADO_API_VERSION}`;
    const list = await adoFetch(fetchFn, listUrl, { headers });
    if (NOT_APPROVED.has(list.status)) return "pending-approval";
    if (!list.ok) return "unavailable";

    const resource = kind === "wiki" ? "wikisearchresults" : "codesearchresults";
    const search = await adoFetch(
      fetchFn,
      `${searchBaseUrl}/${project}/_apis/search/${resource}?api-version=${ADO_API_VERSION}`,
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ searchText: "a", $top: 1, $skip: 0 }),
      },
    );
    if (SEARCH_MISSING.has(search.status)) return "basic-search";
    if (NOT_APPROVED.has(search.status)) return "pending-approval";
    return search.ok ? "active" : "unavailable";
  }
}
