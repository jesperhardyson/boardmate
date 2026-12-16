import type { DataStore } from "../settings/settings-store";

const docId = (projectId: string) => `context:${projectId}`;

export async function loadProjectContext(ds: DataStore, projectId: string): Promise<string> {
  const doc = await ds.getValue<{ text?: unknown }>(docId(projectId));
  // Anyone with the extension can write the document: anything but a string is no context.
  return typeof doc?.text === "string" ? doc.text : "";
}

export async function saveProjectContext(
  ds: DataStore,
  projectId: string,
  text: string,
): Promise<void> {
  await ds.setValue(docId(projectId), { text });
}
