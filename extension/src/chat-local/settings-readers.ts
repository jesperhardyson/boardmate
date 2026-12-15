import { getDataStore } from "../host";
import { loadProjectContext } from "../context/project-context-store";
import { loadCodeSettings } from "../settings/code-settings-store";
import { loadDocCapabilities, loadFieldRoles } from "../settings/settings-store";
import type { LocalChatDeps } from "./local-chat";

// The project settings the local chat reads, from the project's Extension Data documents. Shared by the
// hub's and the sidebar's chat.

export const chatSettingsReaders: Pick<LocalChatDeps, "readProjectContext" | "readFieldRoles" | "readCapabilities" | "readCodeSettings"> = {
  readProjectContext: async (projectId) => loadProjectContext(await getDataStore(), projectId),
  readFieldRoles: async (projectId) => loadFieldRoles(await getDataStore(), projectId),
  readCapabilities: async (projectId) => loadDocCapabilities(await getDataStore(), projectId),
  readCodeSettings: async (projectId) => loadCodeSettings(await getDataStore(), projectId),
};
