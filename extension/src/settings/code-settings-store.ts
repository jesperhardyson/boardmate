import { checkCodeSettings, DEFAULT_CODE_SETTINGS, type CodeSettings } from "@boardmate/shared/src/code-settings";
import type { DataStore } from "./settings-store";

// Code and pull requests (phase 4). A module of its own, loaded when the section is shown.

// The same document the chat reads (chat-local/settings-readers.ts).
const codeKey = (projectId: string) => `code:${projectId}`;

export async function loadCodeSettings(ds: DataStore, projectId: string): Promise<CodeSettings> {
  return checkCodeSettings(await ds.getValue<unknown>(codeKey(projectId))) ?? DEFAULT_CODE_SETTINGS;
}

export async function saveCodeSettings(ds: DataStore, projectId: string, s: CodeSettings): Promise<void> {
  await ds.setValue(codeKey(projectId), { enabled: s.enabled, repos: s.repos, pullRequests: s.pullRequests, files: s.files, diff: s.diff });
}
