import { test, expect } from "vitest";
import type { TypePair } from "@boardmate/shared";
import type { DataStore } from "../settings/settings-store";
import { loadGeneratorSettings, PairsUnknown, saveGeneratorSettings } from "./type-pairs-store";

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

test("malformed stored pairs are dropped (anyone can write the document)", async () => {
  const { ds, store } = memory();
  store.set("childgen:proj", { pairs: [pairs[0], "x", null, { parentType: 1, childType: "Task", relation: "parent-child" }, { parentType: "A", childType: "B", relation: "other" }] });
  expect((await loadGeneratorSettings(ds, "proj")).pairs).toEqual(pairs);
});

test("no saved pairs and a failed discovery: unreadable (never an empty list that a save would write)", async () => {
  const { ds, store } = memory();
  await expect(loadGeneratorSettings(ds, "proj", Promise.resolve(null))).rejects.toBeInstanceOf(PairsUnknown);
  // Saved pairs don't need the discovery.
  store.set("childgen:proj", { pairs });
  expect((await loadGeneratorSettings(ds, "proj", Promise.resolve(null))).pairs).toEqual(pairs);
});
