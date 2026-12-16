import type { DataStore } from "../settings/settings-store";

interface HiddenDoc {
  hiddenIds?: unknown;
}

// What the project has hidden: organization templates and (since 2026-10-21) standard templates, in the same
// list. The document's name is kept for backward compatibility; standard IDs (`default-*`) never collide
// with the organization templates' UUIDs, so the filter of organization templates isn't affected.
const key = (projectId: string) => `hidden-org-templates:${projectId}`;

export async function loadHiddenOrgTemplateIds(ds: DataStore, projectId: string): Promise<string[]> {
  const doc = await ds.getValue<HiddenDoc>(key(projectId));
  // Anyone with the extension can write the document: only string IDs count.
  return Array.isArray(doc?.hiddenIds) ? doc.hiddenIds.filter((x): x is string => typeof x === "string") : [];
}

// Two saves close together are written in turn, so the later one always wins
// (otherwise ADO can reject the second write on a stale __etag).
const queues = new Map<string, Promise<unknown>>();

function serialized<T>(projectId: string, op: () => Promise<T>): Promise<T> {
  const prev = queues.get(projectId) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(op);
  queues.set(projectId, next);
  return next;
}

/** Writes the whole list (the project settings save bar). Duplicates are removed. */
export function saveHiddenTemplateIds(ds: DataStore, projectId: string, ids: readonly string[]): Promise<void> {
  return serialized(projectId, async () => {
    await ds.setValue(key(projectId), { hiddenIds: [...new Set(ids)] });
  });
}
