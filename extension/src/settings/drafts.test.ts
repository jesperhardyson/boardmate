import { test, expect, vi } from "vitest";
import { DEFAULT_DOC_CAPABILITIES } from "@boardmate/shared";
import { DEFAULT_INSIGHTS_SETTINGS } from "@boardmate/shared/src/insights";
import { DEFAULT_CODE_SETTINGS } from "@boardmate/shared/src/code-settings";
import { changedSections, saveChanged, sectionChanges, setDiff, totalChanges, type Persisters, type SettingsState } from "./drafts";

const pair = { parentType: "Feature", childType: "User Story", relation: "parent-child" as const };

function base(): SettingsState {
  return {
    enabled: true,
    insights: { ...DEFAULT_INSIGHTS_SETTINGS, checks: ["description"], types: null },
    generator: { pairs: [pair], maxSuggestions: 10, inheritPaths: true },
    caps: { ...DEFAULT_DOC_CAPABILITIES },
    code: { ...DEFAULT_CODE_SETTINGS },
    roles: {},
    hidden: [],
  };
}

test("setDiff counts the difference as sets", () => {
  expect(setDiff(["a", "b"], ["b", "c"])).toBe(2);
  expect(setDiff(["a"], ["a", "a"])).toBe(0);
});

test("each checkbox, choice and field choice counts as one change", () => {
  const a = base();
  const b: SettingsState = {
    ...a,
    enabled: false,
    insights: { ...a.insights!, checks: ["description", "parent", "decisions"], types: ["Bug"] },
    generator: { pairs: [], maxSuggestions: 5, inheritPaths: false },
    caps: { ...a.caps, repoDocs: true },
    code: { ...a.code!, enabled: true, repos: ["r1"] },
    roles: { Bug: { size: null, priority: "Custom.Prio" } },
    hidden: ["default-title"],
  };
  expect(sectionChanges("enabled", a.enabled, b.enabled)).toBe(1);
  expect(sectionChanges("insights", a.insights, b.insights)).toBe(3);
  expect(sectionChanges("generator", a.generator, b.generator)).toBe(3);
  expect(sectionChanges("caps", a.caps, b.caps)).toBe(1);
  expect(sectionChanges("code", a.code, b.code)).toBe(2);
  expect(sectionChanges("roles", a.roles, b.roles)).toBe(2);
  expect(sectionChanges("hidden", a.hidden, b.hidden)).toBe(1);
  expect(totalChanges(a, b)).toBe(13);
  expect(changedSections(a, b)).toEqual(["enabled", "insights", "generator", "caps", "code", "roles", "hidden"]);
  expect(totalChanges(a, base())).toBe(0);
});

test("a section that couldn't be read (null) never counts as changed", () => {
  const a = { ...base(), insights: null, generator: null, code: null, roles: null };
  expect(totalChanges(a, { ...a })).toBe(0);
});

test("a removed field choice (back to the suggestion) counts; None (null) differs from the suggestion", () => {
  expect(sectionChanges("roles", { Bug: { size: null } }, {})).toBe(1);
  expect(sectionChanges("roles", { Bug: { size: "X" } }, { Bug: { size: null } })).toBe(1);
});

test("saveChanged saves only changed sections; a section that fails stays unsaved with its error", async () => {
  const a = base();
  const b = { ...a, enabled: false, hidden: ["x"], caps: { ...a.caps, wiki: false } };
  const persist: Persisters = {
    enabled: vi.fn(async () => {}),
    insights: vi.fn(async () => {}),
    generator: vi.fn(async () => {}),
    caps: vi.fn(async () => Promise.reject(new Error("409"))),
    code: vi.fn(async () => {}),
    roles: vi.fn(async () => {}),
    hidden: vi.fn(async () => {}),
  };
  const out = await saveChanged(a, b, persist);
  expect(persist.enabled).toHaveBeenCalledWith(false);
  expect(persist.hidden).toHaveBeenCalledWith(["x"]);
  expect(persist.insights).not.toHaveBeenCalled();
  expect(out.failed).toEqual([{ section: "caps", error: "409" }]);
  expect(out.saved.enabled).toBe(false);
  expect(out.saved.hidden).toEqual(["x"]);
  expect(out.saved.caps).toEqual(a.caps);
  expect(changedSections(out.saved, b)).toEqual(["caps"]);
});

test("the code section's diff only counts and is saved with pull requests on; the saved state matches what was written", async () => {
  const a = { ...base(), code: { ...DEFAULT_CODE_SETTINGS, enabled: true, pullRequests: false, diff: false } };
  // The diff checkbox under pull requests off isn't a change.
  expect(sectionChanges("code", a.code, { ...a.code, diff: true })).toBe(0);
  const b = { ...a, code: { ...a.code, pullRequests: true, diff: true } };
  const c = { ...b, code: { ...b.code, pullRequests: false } }; // diff stays checked in the draft, pull requests off
  const persist = { enabled: vi.fn(), insights: vi.fn(), generator: vi.fn(), caps: vi.fn(), code: vi.fn(async () => {}), roles: vi.fn(), hidden: vi.fn() } as unknown as Persisters;
  const first = await saveChanged(a, b, persist);
  expect(first.saved.code).toMatchObject({ pullRequests: true, diff: true });
  const out = await saveChanged(first.saved, c, persist);
  expect(persist.code).toHaveBeenLastCalledWith(expect.objectContaining({ pullRequests: false, diff: false }));
  expect(out.saved.code).toMatchObject({ pullRequests: false, diff: false });
  expect(totalChanges(out.saved, c)).toBe(0);
});
