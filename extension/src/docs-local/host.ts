import { getToken, pageAdoUrls } from "../host";
import { currentOrg, currentUser } from "../host-session";
import { localCodeRepos, localDocSourcesFound, localDocSourcesStatus, localWikiPages, type LocalSourcesDeps } from "./local-sources";

// The settings page's source reads bound to this iframe's user and organization. A lazy chunk, so the
// page's startup script carries none of it.

const deps = (): LocalSourcesDeps => ({ getToken, getAdoUrls: pageAdoUrls, org: currentOrg(), user: currentUser() });

export const docSourcesStatus = (projectId: string) => localDocSourcesStatus(projectId, deps());
export const docSourcesFound = (projectId: string) => localDocSourcesFound(projectId, deps());
export const codeRepos = (projectId: string) => localCodeRepos(projectId, deps());
export const wikiPages = (projectId: string) => localWikiPages(projectId, deps());
