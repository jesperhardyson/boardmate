import type { AdoCaller } from "@boardmate/shared/src/ai/engine/auth/caller";
import type { AdoUrls } from "@boardmate/shared/src/ai/engine/auth/ado-urls";
import { ADO_NOT_RESPONDING } from "@boardmate/shared/src/ai/engine/ado-fetch";
import { inPageLanguage } from "../i18n/en-engine";
import { WorkItemSearchService } from "@boardmate/shared/src/ai/engine/chat/search/work-item-search";
import type { ToolExecContext } from "@boardmate/shared/src/ai/engine/chat/tool-common";
import { IdentitySearch } from "@boardmate/shared/src/ai/engine/workitem/identity-search";
import { identityId, ProjectPeopleService } from "@boardmate/shared/src/ai/engine/workitem/project-people";

// The tools' context in the browser, shared by the local chat and the # and @ suggestions: the user's own token and
// the page's Azure DevOps addresses (callerCtx).

export interface LocalSession {
  token: string;
  orgName: string;
  orgId: string;
  user: { id: string; displayName?: string; uniqueName?: string };
  /** The page's ADO addresses (host.ts pageAdoUrls); never built from the org name here. */
  adoUrls: AdoUrls;
}

/** The session as an entry's host gives it: the token and the page's addresses are read per call. */
export type HostSession = Omit<LocalSession, "token" | "adoUrls">;

/** How an entry gets the page's ADO addresses (host.ts pageAdoUrls); null = unknown, so no call is made. */
export type GetAdoUrls = () => Promise<AdoUrls | null>;

/** The page's addresses, or a throw before any call when they are unknown (the entry's "not responding" path). */
export async function requireAdoUrls(getAdoUrls: GetAdoUrls): Promise<AdoUrls> {
  const urls = await getAdoUrls();
  if (!urls) throw new Error(inPageLanguage(ADO_NOT_RESPONDING));
  return urls;
}

const defaultFetch: typeof fetch = (url, init) => fetch(url, init);

// One per page: they learn whether Search and identity search are available, and keep the project's people for
// 5 minutes. Their caches key on the org id and user id (scopeKey), so one page never mixes users or organizations.
const workItemSearch = new WorkItemSearchService();
const services = new WeakMap<typeof fetch, { identities: IdentitySearch; people: ProjectPeopleService }>();

function servicesFor(fetchFn: typeof fetch) {
  let s = services.get(fetchFn);
  if (!s) {
    s = { identities: new IdentitySearch({ fetchFn }), people: new ProjectPeopleService({ fetchFn }) };
    services.set(fetchFn, s);
  }
  return s;
}

export function localToolContext(session: LocalSession, projectId: string, opts: { projectName?: string; signal?: AbortSignal; fetchFn?: typeof fetch }): ToolExecContext {
  const fetchFn = opts.fetchFn ?? defaultFetch;
  const urls = session.adoUrls;
  const caller: AdoCaller = { token: session.token, userId: session.user.id, org: { id: session.orgId, name: session.orgName }, ado: urls };
  const { identities, people } = servicesFor(fetchFn);
  const { displayName, uniqueName } = session.user;
  return {
    token: session.token,
    projectId,
    ...(opts.projectName ? { projectName: opts.projectName } : {}),
    org: caller.org,
    userId: session.user.id,
    adoBaseUrl: urls.ado,
    searchBaseUrl: urls.search,
    analyticsBaseUrl: urls.analytics,
    workItemSearch,
    fetchFn,
    ...(opts.signal ? { signal: opts.signal } : {}),
    searchIdentities: (query: string) => identities.search(query, caller),
    listPeople: () => people.forProject(projectId, caller),
    seenPeople: new Map(),
    ...(displayName && uniqueName ? { currentUser: { displayName, uniqueName, ...identityId(session.user.id) } } : {}),
  };
}
