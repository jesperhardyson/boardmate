import * as SDK from "azure-devops-extension-sdk";
import type { WorkItemRef } from "@boardmate/shared";
import { hostConnectionStore } from "../ai-connection/connection-store";
import { localSuggestions } from "../chat-local/local-suggest";
import { loadProjectContext } from "../context/project-context-store";
import { getDataStore, getToken, pageAdoUrls } from "../host";
import { currentOrg, currentUser } from "../host-session";
import type { StoredPromptTemplate } from "../prompts/template-store";
import { loadDocCapabilities, loadFieldRoles } from "../settings/settings-store";
import { localEditorFields, localFieldRoles, localPreviewRun, localPromptPreview, type LocalPreviewDeps, type LocalSettingsDeps } from "./local-settings";

// The settings pages' AI reads bound to this iframe's user, organization and extension. A lazy chunk,
// so the pages' startup scripts carry none of it.

function settingsDeps(): LocalSettingsDeps {
  const org = currentOrg();
  return {
    session: { orgName: org.name, orgId: org.id, user: currentUser() },
    getToken,
    getAdoUrls: pageAdoUrls,
    extensionId: SDK.getExtensionContext().extensionId,
    readFieldRoles: async (projectId) => loadFieldRoles(await getDataStore(), projectId),
  };
}

function previewDeps(): LocalPreviewDeps {
  const { session, getToken: token, getAdoUrls } = settingsDeps();
  const { publisherId, extensionId } = SDK.getExtensionContext();
  return {
    session,
    getToken: token,
    getAdoUrls,
    extension: { publisherId, extensionId },
    readProjectContext: async (projectId) => loadProjectContext(await getDataStore(), projectId),
    readCapabilities: async (projectId) => loadDocCapabilities(await getDataStore(), projectId),
  };
}

export const loadFieldRoleRows = (projectId: string) => localFieldRoles(projectId, settingsDeps());

export const loadEditorFields = (projectId: string) => localEditorFields(projectId, settingsDeps());

/** The template editor's test run against a work item in `projectId`, and its work item picker. */
export function trialRun(projectId: string) {
  const suggest = localSuggestions({ getToken, getAdoUrls: pageAdoUrls, org: currentOrg(), user: currentUser(), projectId });
  return {
    onPreview: (t: StoredPromptTemplate, id: number) => localPromptPreview(projectId, id, t, previewDeps()),
    onPreviewRun: (t: StoredPromptTemplate, id: number, signal: AbortSignal) =>
      localPreviewRun(projectId, id, t, signal, { ...previewDeps(), store: hostConnectionStore() }),
    suggestWorkItems: (q: string): Promise<WorkItemRef[]> => suggest.suggestWorkItems(q),
    // An empty query gives the most recently changed work items (`recent`).
    recentWorkItems: (): Promise<WorkItemRef[]> => suggest.suggestWorkItems(""),
  };
}
