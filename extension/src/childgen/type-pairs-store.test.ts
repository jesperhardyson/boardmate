import { test, expect } from "vitest";
import type { TypePair } from "@boardmate/shared";
import type { DataStore } from "../settings/settings-store";
import { loadGeneratorSettings, saveGeneratorSettings } from "./type-pairs-store";

function memory(): { ds: DataStore; store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  return { store, ds: { getValue: async (k) => store.get(k) as never, setValue: async (k, v) => void store.set(k, v) } };
}

const pairs: TypePair[] = [{ parentType: "User Story", childType: "Task", relation: "parent-child" }];

test("saved pairs and options are read back; the whole document is written", async () => {
  const { ds, store } = memory();
  await saveGeneratorSettings(ds, "proj", { pairs, maxSuggestions: 5, inheritPaths: false });
  expect(store.get("childgen:proj")).toEqual({ pairs, maxSuggestions: 5, inheritPaths: false });
  expect(await loadGeneratorSettings(ds, "proj")).toEqual({ pairs, maxSuggestions: 5, inheritPaths: false });
});

test("without a document, or an older one with only the pairs, the defaults apply", async () => {
  const { ds, store } = memory();
  expect(await loadGeneratorSettings(ds, "proj")).toEqual({ pairs: [], maxSuggestions: 10, inheritPaths: true });
  // Nothing saved: every discovered pair is on (the engine's default too), so the checkboxes match what users get.
  expect(await loadGeneratorSettings(ds, "proj", Promise.resolve(pairs))).toEqual({ pairs, maxSuggestions: 10, inheritPaths: true });
  store.set("childgen:proj", { pairs });
  expect(await loadGeneratorSettings(ds, "proj")).toEqual({ pairs, maxSuggestions: 10, inheritPaths: true });
});

test("a saved empty list stays empty even with discovered pairs (an admin turned Break down off)", async () => {
  const { ds, store } = memory();
  store.set("childgen:proj", { pairs: [] });
  expect((await loadGeneratorSettings(ds, "proj", Promise.resolve(pairs))).pairs).toEqual([]);
});
