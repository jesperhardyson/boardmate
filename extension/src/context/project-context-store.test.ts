import { test, expect } from "vitest";
import { loadProjectContext, saveProjectContext } from "./project-context-store";
import type { DataStore } from "../settings/settings-store";

function memStore(): DataStore {
  const m = new Map<string, unknown>();
  return {
    getValue: async <T>(key: string) => m.get(key) as T | undefined,
    setValue: async <T>(key: string, value: T) => {
      m.set(key, value);
    },
  };
}

test("save and read back the same text (round trip)", async () => {
  const ds = memStore();
  await saveProjectContext(ds, "proj1", "team conventions and domain glossary");
  expect(await loadProjectContext(ds, "proj1")).toBe("team conventions and domain glossary");
});

test("missing context gives an empty string", async () => {
  expect(await loadProjectContext(memStore(), "proj1")).toBe("");
});

test("isolated per projectId", async () => {
  const ds = memStore();
  await saveProjectContext(ds, "proj1", "a");
  expect(await loadProjectContext(ds, "proj2")).toBe("");
});

test("a malformed document gives no context", async () => {
  const ds = memStore();
  await ds.setValue("context:p", { text: { evil: true } });
  expect(await loadProjectContext(ds, "p")).toBe("");
  await ds.setValue("context:p", "text");
  expect(await loadProjectContext(ds, "p")).toBe("");
});
