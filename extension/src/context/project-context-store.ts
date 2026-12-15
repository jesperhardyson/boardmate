import type { DataStore } from "../settings/settings-store";

const docId = (projectId: string) => `context:${projectId}`;

export async function loadProjectContext(ds: DataStore, projectId: string): Promise<string> {
  const doc = await ds.getValue<{ text?: string }>(docId(projectId));
  return doc?.text ?? "";
}

export async function saveProjectContext(
  ds: DataStore,
  projectId: string,
  text: string,
): Promise<void> {
  await ds.setValue(docId(projectId), { text });
}
