import { test, expect } from "vitest";
import {
  loadSettings,
  saveSettings,
  isEffectivelyEnabled,
  loadDocCapabilities,
  saveDocCapabilities,
  type DataStore,
} from "./settings-store";

function memStore(): DataStore {
  const m = new Map<string, unknown>();
  return {
    getValue: async <T>(key: string) => m.get(key) as T | undefined,
    setValue: async <T>(key: string, value: T) => {
      m.set(key, value);
    },
  };
}

test("no project (the organization page): the project document isn't read, and nothing counts as turned on there", async () => {
  const ds = memStore();
  await ds.setValue("project:", { projectEnabled: true });
  await ds.setValue("org", { activateEverywhere: false, enabledProjects: ["p1"] });
  const keys: string[] = [];
  const watched: DataStore = { getValue: async <T,>(k: string) => (keys.push(k), ds.getValue<T>(k)), setValue: ds.setValue };
  const s = await loadSettings(watched, "");
  expect(keys).toEqual(["org"]);
  expect(s.projectEnabled).toBe(false);
  expect(s.enabledProjects).toEqual(["p1"]);
});

test("save and read round trip", async () => {
  const ds = memStore();
  await saveSettings(ds, "proj1", {
    projectEnabled: true,
    activateEverywhere: false,
  });
  const s = await loadSettings(ds, "proj1");
  expect(s.projectEnabled).toBe(true);
});

test("isEffectivelyEnabled true if org OR project is on", () => {
  expect(isEffectivelyEnabled({ projectEnabled: false, activateEverywhere: true })).toBe(true);
  expect(isEffectivelyEnabled({ projectEnabled: true, activateEverywhere: false })).toBe(true);
  expect(isEffectivelyEnabled({ projectEnabled: false, activateEverywhere: false })).toBe(false);
});

test("central allowlist: isEffectivelyEnabled true if the project is in enabledProjects", () => {
  const s = {
    projectEnabled: false,
    activateEverywhere: false,
    enabledProjects: ["proj1"],
  };
  expect(isEffectivelyEnabled(s, "proj1")).toBe(true);
  expect(isEffectivelyEnabled(s, "proj2")).toBe(false);
});

test("enabledProjects is saved at org level and shared between projects", async () => {
  const ds = memStore();
  await saveSettings(ds, "proj1", { enabledProjects: ["proj9"] });
  const other = await loadSettings(ds, "proj2");
  expect(other.enabledProjects).toEqual(["proj9"]);
});

test("the backend address is no longer a setting: an old stored value isn't read or rewritten", async () => {
  const ds = memStore();
  await ds.setValue("org", { backendUrl: "https://old.example", activateEverywhere: false });
  const s = await loadSettings(ds, "proj1");
  expect("backendUrl" in s).toBe(false);
  await saveSettings(ds, "proj1", { activateEverywhere: true });
  // The old value stays untouched (not removed), but nothing new is written.
  expect(await ds.getValue("org")).toEqual({ backendUrl: "https://old.example", activateEverywhere: true });
  // @ts-expect-error backendUrl no longer exists in Settings
  await saveSettings(ds, "proj1", { backendUrl: "https://new.example" });
  expect((await ds.getValue<{ backendUrl?: string }>("org"))?.backendUrl).toBe("https://old.example");
});

test("project settings are isolated per projectId", async () => {
  const ds = memStore();
  await saveSettings(ds, "proj1", { projectEnabled: true });
  const other = await loadSettings(ds, "proj2");
  expect(other.projectEnabled).toBe(false);
});

test("the org setting (activateEverywhere) is shared between projects", async () => {
  const ds = memStore();
  await saveSettings(ds, "proj1", { activateEverywhere: true });
  const other = await loadSettings(ds, "proj2");
  expect(other.activateEverywhere).toBe(true);
});

test("loadSettings reads the org and project documents in parallel (one network round trip, not two)", async () => {
  const started: string[] = [];
  const pending: Array<() => void> = [];
  const ds: DataStore = {
    getValue: <T>(key: string) => {
      started.push(key);
      return new Promise<T | undefined>((resolve) => pending.push(() => resolve(undefined)));
    },
    setValue: async () => {},
  };
  const loading = loadSettings(ds, "p1");
  await Promise.resolve();
  expect(started).toEqual(["org", "project:p1"]);
  pending.forEach((r) => r());
  expect((await loading).projectEnabled).toBe(false);
});

test("loadDocCapabilities gives the defaults when the document is missing", async () => {
  expect(await loadDocCapabilities(memStore(), "p1")).toEqual({ wiki: true, adoDocs: true, repoDocs: false });
});

test("saveDocCapabilities writes the capabilities:<project> document and it reads back", async () => {
  const ds = memStore();
  await saveDocCapabilities(ds, "p1", { wiki: false, adoDocs: true, repoDocs: true });
  expect(await ds.getValue("capabilities:p1")).toEqual({ wiki: false, adoDocs: true, repoDocs: true });
  expect(await loadDocCapabilities(ds, "p1")).toEqual({ wiki: false, adoDocs: true, repoDocs: true });
});

test("loadDocCapabilities only accepts boolean fields", async () => {
  const ds = memStore();
  await ds.setValue("capabilities:p1", { wiki: "no", repoDocs: true });
  expect(await loadDocCapabilities(ds, "p1")).toEqual({ wiki: true, adoDocs: true, repoDocs: true });
});

test("the role mapping is saved in the same document the engine reads (fieldroles:<project>)", async () => {
  const { loadFieldRoles, saveFieldRoles } = await import("./settings-store");
  const store = new Map<string, unknown>();
  const ds = {
    getValue: async <T,>(k: string) => store.get(k) as T | undefined,
    setValue: async (k: string, v: unknown) => {
      store.set(k, v);
    },
  };
  expect(await loadFieldRoles(ds as never, "p1")).toEqual({});
  await saveFieldRoles(ds as never, "p1", { Requirement: { size: "Custom.Estimate" } });
  expect(store.get("fieldroles:p1")).toEqual({ roles: { Requirement: { size: "Custom.Estimate" } } });
  store.set("fieldroles:p1", { roles: { Requirement: { size: "a/../b" } } });
  expect(await loadFieldRoles(ds as never, "p1")).toEqual({ Requirement: {} });
});

// --- Insights ---
import { loadInsightsSettings, saveInsightsSettings } from "./settings-store";
import { DEFAULT_INSIGHTS_SETTINGS } from "@boardmate/shared/src/insights";

test("Insights: a missing document or wrong shape gives the default; saved reads back", async () => {
  const ds = memStore();
  expect(await loadInsightsSettings(ds, "p1")).toEqual(DEFAULT_INSIGHTS_SETTINGS);
  await ds.setValue("insights:p1", { enabled: "no" });
  expect(await loadInsightsSettings(ds, "p1")).toEqual(DEFAULT_INSIGHTS_SETTINGS);
  const mine = { enabled: false, checks: ["description" as const], types: ["Requirement"] };
  await saveInsightsSettings(ds, "p1", mine);
  expect(await loadInsightsSettings(ds, "p1")).toEqual(mine);
  expect(await loadInsightsSettings(ds, "p2")).toEqual(DEFAULT_INSIGHTS_SETTINGS);
});

import { loadCodeSettings, saveCodeSettings } from "./code-settings-store";
import { DEFAULT_CODE_SETTINGS } from "@boardmate/shared/src/code-settings";

test("settings-store: load/save code:<projectId>, wrong shape → default", async () => {
  const ds = memStore();
  expect(await loadCodeSettings(ds, "p1")).toEqual(DEFAULT_CODE_SETTINGS);
  await ds.setValue("code:p1", { enabled: "yes" });
  expect(await loadCodeSettings(ds, "p1")).toEqual(DEFAULT_CODE_SETTINGS);
  const on = { enabled: true, repos: ["R1"], pullRequests: true, files: false, diff: true };
  await saveCodeSettings(ds, "p1", { ...on, extra: 1 } as never);
  expect(await ds.getValue("code:p1")).toEqual(on);
  expect(await loadCodeSettings(ds, "p1")).toEqual(on);
});

test("loadActivation: on/off from the org and project documents; a read error is thrown, never read as on (rule 18)", async () => {
  const { loadActivation } = await import("./settings-store");
  const ds = memStore();
  expect(await loadActivation(ds, "p1")).toBe(false);
  await saveSettings(ds, "p1", { projectEnabled: true });
  expect(await loadActivation(ds, "p1")).toBe(true);
  await saveSettings(ds, "p2", { enabledProjects: ["p2"] });
  expect(await loadActivation(ds, "p2")).toBe(true);
  const broken: DataStore = { getValue: () => Promise.reject(new Error("no access")), setValue: async () => {} };
  await expect(loadActivation(broken, "p1")).rejects.toThrow("no access");
});

test("malformed org and project documents give the defaults (a string enabledProjects never substring-matches)", async () => {
  const ds = memStore();
  await ds.setValue("org", { activateEverywhere: "yes", enabledProjects: "proj-1,proj-2", model: 5 });
  await ds.setValue("project:proj-1", { projectEnabled: "true" });
  const s = await loadSettings(ds, "proj-1");
  expect(s).toEqual({ projectEnabled: false, activateEverywhere: false, enabledProjects: undefined, model: undefined, language: "en" });
  expect(isEffectivelyEnabled(s, "proj-1")).toBe(false);
  expect(isEffectivelyEnabled(s, "proj")).toBe(false);

  await ds.setValue("org", { enabledProjects: ["proj-1", 7, null] });
  await ds.setValue("project:proj-1", "not an object");
  const t = await loadSettings(ds, "proj-1");
  expect(t.enabledProjects).toEqual(["proj-1"]);
  expect(t.projectEnabled).toBe(false);
});

test("the organization language: only \"sv\" reads as Swedish; anything else, or nothing, reads as English", async () => {
  for (const [org, want] of [
    [{ language: "sv" }, "sv"],
    [{ language: "en" }, "en"],
    [{}, "en"],
    [{ language: "SV" }, "en"],
    [{ language: 1 }, "en"],
    [{ language: "de" }, "en"],
    ["sv", "en"],
    [undefined, "en"],
  ] as const) {
    const ds = memStore();
    if (org !== undefined) await ds.setValue("org", org);
    expect((await loadSettings(ds, "p1")).language, JSON.stringify(org)).toBe(want);
  }
});

test("saving the language keeps the organization's other settings", async () => {
  const ds = memStore();
  await ds.setValue("org", { activateEverywhere: true, enabledProjects: ["p1"], model: "m" });
  await saveSettings(ds, "", { language: "sv" });
  expect(await ds.getValue("org")).toEqual({ activateEverywhere: true, enabledProjects: ["p1"], model: "m", language: "sv" });
});
