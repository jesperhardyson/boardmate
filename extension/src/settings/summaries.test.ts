import { test, expect } from "vitest";
import { panelSummaries } from "./summaries";
import { STANDARD_TEMPLATE_IDS } from "../prompts/standard-template-ids";
import type { SettingsState } from "./drafts";

function state(hidden: string[]): SettingsState {
  return {
    enabled: true,
    insights: null,
    generator: { pairs: [], maxSuggestions: 8, inheritPaths: true } as unknown as SettingsState["generator"],
    caps: { wiki: false, adoDocs: false, repoDocs: false } as unknown as SettingsState["caps"],
    code: null,
    roles: null,
    hidden,
  };
}

const ctx = { discovered: [], ownTemplates: 1, orgTemplateIds: ["o1", "o2"], types: undefined };

test("Prompt templates: hidden templates count as hidden, the badge says On", () => {
  const std = STANDARD_TEMPLATE_IDS.length;
  const one = panelSummaries(state(["o1"]), ctx).templates;
  expect(one.text).toBe(`${std} standard · 2 from the organization · 1 project · 1 hidden`);
  expect(one.pill).toBe("On");
  const two = panelSummaries(state(["o1", STANDARD_TEMPLATE_IDS[0]!]), ctx).templates;
  expect(two.text).toMatch(/ · 2 hidden$/);
  expect(two.text + two.pill).not.toMatch(/inactive|disabled/i);
});

// --- S2: one status vocabulary (On / Off / Needs attention) with a tone, details in the summary line ---

test("the badges use the shared vocabulary and tones", () => {
  const off = panelSummaries(state([]), ctx);
  expect(off.sources).toMatchObject({ pill: "Off", tone: "neutral" });
  expect(off.insights).toMatchObject({ pill: "Unknown", tone: "neutral" });
  expect(off.fields).toMatchObject({ pill: "Unknown", tone: "neutral" });
  expect(off.templates).toMatchObject({ pill: "On", tone: "ok" });
  expect(off.generator).toMatchObject({ pill: "Off", tone: "neutral" });
  expect(panelSummaries({ ...state([]), generator: null }, ctx).generator).toMatchObject({ pill: "Unknown", tone: "neutral" });
  const on = panelSummaries(
    { ...state([]), caps: { wiki: true, adoDocs: false, repoDocs: false } as unknown as SettingsState["caps"], roles: {} },
    ctx,
  );
  expect(on.sources).toMatchObject({ pill: "On", tone: "ok" });
  expect(on.sources.text).toBe("1 of 3 on · code off");
  expect(on.fields).toMatchObject({ pill: "Suggested", tone: "neutral" });
  const custom = panelSummaries({ ...state([]), roles: { Bug: { description: null } } }, ctx);
  expect(custom.fields).toMatchObject({ pill: "Customized", tone: "neutral" });
});

test("every template hidden: the templates badge says Off", () => {
  const all = [...STANDARD_TEMPLATE_IDS, "o1", "o2"];
  const s = panelSummaries(state(all), { ...ctx, ownTemplates: 0 }).templates;
  expect(s).toMatchObject({ pill: "Off", tone: "neutral" });
});

// --- S7/S8: "n of 3 on · code on (n repos)" and "n of m pairs on" ---

test("Sources: how many of the four sources are on, and which repos code may read", () => {
  const caps = { wiki: true, adoDocs: true, repoDocs: false } as unknown as SettingsState["caps"];
  const code = (repos: "all" | string[]) => ({ enabled: true, repos, pullRequests: true, files: true, diff: false }) as unknown as SettingsState["code"];
  const at = (c: SettingsState["code"]) => panelSummaries({ ...state([]), caps, code: c }, ctx).sources.text;
  expect(at(code(["r1"]))).toBe("2 of 3 on · code on (1 repo)");
  expect(at(code(["r1", "r2"]))).toBe("2 of 3 on · code on (2 repos)");
  expect(at(code("all"))).toBe("2 of 3 on · code on (all repos)");
  expect(at(code([]))).toBe("2 of 3 on · code on (no repos)");
  expect(at(null)).toBe("1 of 3 on · code off");
  expect(panelSummaries(state([]), ctx).sources.text).toBe("0 of 3 on · code off");
});

test("Break down: 'n of m pairs on' counts only pairs the project still has", () => {
  const discovered = [
    { parentType: "Feature", childType: "User Story", relation: "parent-child" as const },
    { parentType: "User Story", childType: "Task", relation: "parent-child" as const },
  ];
  const generator = { pairs: [discovered[0]!, { parentType: "Epic", childType: "Feature", relation: "parent-child" as const }], maxSuggestions: 8, inheritPaths: true };
  const s = panelSummaries({ ...state([]), generator }, { ...ctx, discovered }).generator;
  expect(s).toMatchObject({ text: "1 of 2 pairs on", pill: "On", tone: "ok" });
});

test("Templates: no organization templates leaves the organization out of the summary", () => {
  const std = STANDARD_TEMPLATE_IDS.length;
  expect(panelSummaries(state([STANDARD_TEMPLATE_IDS[0]!]), { ...ctx, orgTemplateIds: [] }).templates.text).toBe(`${std} standard · 1 project · 1 hidden`);
});
