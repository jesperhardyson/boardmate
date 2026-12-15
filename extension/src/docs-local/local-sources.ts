import { DEFAULT_CODE_SETTINGS, type DocSourcesFound, type DocSourcesStatus } from "@boardmate/shared";
import type { AdoCaller } from "@boardmate/shared/src/ai/engine/auth/caller";
import type { ToolExecContext } from "@boardmate/shared/src/ai/engine/chat/tool-common";
import { defaultFetch } from "../ai-local/services";
import { localDocServices } from "../ai-local/doc-services";
import type { WikiPageOption } from "../api/wiki-pages-client";
import { requireAdoUrls, type GetAdoUrls } from "../chat-local/local-tools";

// What the project settings show about the documentation and code sources, read in the browser
// with the user's own token. Only names, counts and status, never content.

export interface LocalSourcesDeps {
  getToken: () => Promise<string>;
  getAdoUrls: GetAdoUrls;
  org: { id: string; name: string };
  user: { id: string };
  fetchFn?: typeof fetch;
}

/** The caller context (callerCtx): the page's ADO addresses (never configuration) and the user's token. Throws when the
 * addresses are unknown. */
async function callerContext(projectId: string, deps: LocalSourcesDeps) {
  const fetchFn = deps.fetchFn ?? defaultFetch;
  const ado = await requireAdoUrls(deps.getAdoUrls);
  const token = await deps.getToken();
  const caller: AdoCaller = { token, userId: deps.user.id, org: deps.org, ado };
  const ctx = { token, projectId, org: deps.org, userId: deps.user.id, adoBaseUrl: ado.ado, searchBaseUrl: ado.search, fetchFn } as ToolExecContext;
  return { caller, ctx, services: localDocServices(fetchFn) };
}

/** The wiki's and the repos' status. The Azure DevOps help needs a local index the browser doesn't have. */
export async function localDocSourcesStatus(projectId: string, deps: LocalSourcesDeps): Promise<DocSourcesStatus> {
  const { caller, services } = await callerContext(projectId, deps);
  return { ...(await services.status.forProject(projectId, caller)), adoDocs: "unavailable" };
}

/** "Found in the project": an error in one list gives null for that list only. Anything else gives null. */
export async function localDocSourcesFound(projectId: string, deps: LocalSourcesDeps): Promise<DocSourcesFound | null> {
  try {
    const { ctx, services } = await callerContext(projectId, deps);
    const safe = <T,>(p: Promise<T | null>): Promise<T | null> => p.catch(() => null);
    const [wikis, repos] = await Promise.all([safe(services.wiki.overview(ctx, deps.user.id)), safe(services.repo.overview(ctx, deps.user.id))]);
    return { wikis, repos: repos?.repos ?? null, ...(repos && repos.more > 0 ? { moreRepos: repos.more } : {}) };
  } catch {
    return null;
  }
}

/** The project's repos (id and name) for the code settings' choice; the choice itself does not filter. Error → null. */
export async function localCodeRepos(projectId: string, deps: LocalSourcesDeps): Promise<{ id: string; name: string }[] | null> {
  try {
    const { ctx, services } = await callerContext(projectId, deps);
    const repos = await services.code.listRepos({ ...ctx, settings: DEFAULT_CODE_SETTINGS });
    return Array.isArray(repos) ? repos.map((r) => ({ id: r.id, name: r.name })) : null;
  } catch {
    return null;
  }
}

/** The wiki pages the template editor can pin; no content is read. Error → null. */
export async function localWikiPages(projectId: string, deps: LocalSourcesDeps): Promise<WikiPageOption[] | null> {
  try {
    const { ctx, services } = await callerContext(projectId, deps);
    return await services.wiki.listPages(ctx, deps.user.id);
  } catch {
    return null;
  }
}
