import { test, expect } from "vitest";
import { loadHiddenOrgTemplateIds, saveHiddenTemplateIds } from "./hidden-org-templates-store";
import type { DataStore } from "../settings/settings-store";

function fakeDataStore(): DataStore & { writes: unknown[] } {
  const store = new Map<string, unknown>();
  const writes: unknown[] = [];
  return {
    writes,
    async getValue<T>(key: string) {
      return store.get(key) as T | undefined;
    },
    async setValue<T>(key: string, value: T) {
      writes.push(value);
      store.set(key, value);
    },
  };
}

test("empty list when no document is saved", async () => {
  expect(await loadHiddenOrgTemplateIds(fakeDataStore(), "p1")).toEqual([]);
});

test("the whole list is written and read back, without duplicates", async () => {
  const ds = fakeDataStore();
  await saveHiddenTemplateIds(ds, "p1", ["t1", "default-title", "t1"]);
  expect(await loadHiddenOrgTemplateIds(ds, "p1")).toEqual(["t1", "default-title"]);
});

test("two saves close together are written in turn; the later one wins", async () => {
  const ds = fakeDataStore();
  await Promise.all([saveHiddenTemplateIds(ds, "p1", ["a"]), saveHiddenTemplateIds(ds, "p1", ["b"])]);
  expect(ds.writes).toEqual([{ hiddenIds: ["a"] }, { hiddenIds: ["b"] }]);
  expect(await loadHiddenOrgTemplateIds(ds, "p1")).toEqual(["b"]);
});

test("a malformed document gives only the string IDs (or none)", async () => {
  const ds = fakeDataStore();
  await ds.setValue("hidden-org-templates:p", { hiddenIds: "default-title" });
  expect(await loadHiddenOrgTemplateIds(ds, "p")).toEqual([]);
  await ds.setValue("hidden-org-templates:p", { hiddenIds: ["a", 1, null, "b"] });
  expect(await loadHiddenOrgTemplateIds(ds, "p")).toEqual(["a", "b"]);
});
