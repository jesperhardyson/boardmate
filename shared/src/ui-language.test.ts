import { test, expect } from "vitest";
import { parseUiLanguage } from "./ui-language";

test("parseUiLanguage: only \"sv\" is Swedish", () => {
  expect(parseUiLanguage("sv")).toBe("sv");
  for (const x of ["en", "SV", "de", "", 1, null, undefined, {}, ["sv"]]) expect(parseUiLanguage(x)).toBe("en");
});

import { withDefaultLanguage, DEFAULT_TO_ENGLISH } from "./ui-language";
import { DEFAULT_TEMPLATES } from "./default-templates";
import { BASE_PROMPT, FIELD_LANGUAGE_RULE } from "./ai/engine/prompts/prompt-library";
import { ANSWER_LANGUAGE_RULE, chatSystemBase } from "./ai/engine/chat/chat-prompt";
import { buildChildGeneratorSystemPrompt } from "./ai/engine/prompts/child-generator-prompt";
import { buildTestStepsMessages } from "./ai/test-steps-prompt";
import { buildAnalyzeMessages } from "./ai/engine/insights/analyze-prompt";
import { buildTemplateMessages } from "./ai/engine/prompts/template-messages";
import type { PromptTemplateV2 } from "./ai/engine/prompts/prompt-library";

const SV = "default to Swedish";

test("withDefaultLanguage: English is unchanged, Swedish swaps the fallback, other text is untouched", () => {
  const rule = `Answer in the user's language; ${DEFAULT_TO_ENGLISH}.`;
  expect(withDefaultLanguage(rule, "en")).toBe(rule);
  expect(withDefaultLanguage(rule, "sv")).toBe(`Answer in the user's language; ${SV}.`);
  expect(withDefaultLanguage("Be short.", "sv")).toBe("Be short.");
});

test("every language rule says the phrase the switch looks for (a reworded rule would stop switching)", () => {
  for (const text of [BASE_PROMPT, FIELD_LANGUAGE_RULE, ANSWER_LANGUAGE_RULE, buildChildGeneratorSystemPrompt("Task", 5)]) {
    expect(text).toContain(DEFAULT_TO_ENGLISH);
  }
  for (const d of DEFAULT_TEMPLATES) expect(d.system, d.id).toContain(DEFAULT_TO_ENGLISH);
});

test("the chat, Break down, test steps and Insights prompts fall back to the org language; English stays byte-identical", () => {
  const features = new Set<never>();
  expect(chatSystemBase({ listFields: false, features, defaultLanguage: "en" })).toBe(chatSystemBase({ listFields: false, features }));
  expect(chatSystemBase({ listFields: false, features, defaultLanguage: "sv" })).toContain(SV);
  expect(chatSystemBase({ listFields: false, features, defaultLanguage: "sv" })).not.toContain(DEFAULT_TO_ENGLISH);

  expect(buildChildGeneratorSystemPrompt("Task", 5, false, undefined, "sv")).toContain(SV);
  expect(buildChildGeneratorSystemPrompt("Task", 5, false, undefined, "en")).toBe(buildChildGeneratorSystemPrompt("Task", 5));

  const ctx = { rev: 1, title: "T", description: "", stepsXml: "", requirements: [], siblings: [], shared: [] };
  const base = { items: [] } as unknown as Parameters<typeof buildTestStepsMessages>[1];
  expect(buildTestStepsMessages(ctx, base, "sv")[0]!.content).toContain(SV);
  expect(buildTestStepsMessages(ctx, base)[0]!.content).toBe(buildTestStepsMessages(ctx, base, "en")[0]!.content);

  const item = { id: 1, rev: 1, title: "T", type: "Task", category: null, assignedTo: "", iterationPath: "", stateCategory: "Proposed", description: "d", acceptance: null } as unknown as Parameters<typeof buildAnalyzeMessages>[0]["item"];
  const input = { item, comments: [], linked: [], checks: [] };
  expect(buildAnalyzeMessages({ ...input, defaultLanguage: "sv" })[0].content).toContain(SV);
  expect(buildAnalyzeMessages(input)[0].content).toContain(DEFAULT_TO_ENGLISH);
});

test("field templates: Boardmate's rules and standard templates switch; a template someone wrote keeps its own words", () => {
  const args = { values: {}, related: {}, context: "", format: "text" as const };
  const standard = DEFAULT_TEMPLATES.find((d) => d.id === "default-description")! as unknown as PromptTemplateV2;
  const sys = (template: PromptTemplateV2 | null, defaultLanguage?: "en" | "sv", adhoc?: string) =>
    buildTemplateMessages({ ...args, template, ...(adhoc ? { adhoc } : {}), ...(defaultLanguage ? { defaultLanguage } : {}) })[0]!.content;
  expect(sys(standard, "sv")).toContain(SV);
  expect(sys(standard, "sv")).not.toContain(DEFAULT_TO_ENGLISH);
  expect(sys(standard)).toBe(sys(standard, "en"));

  const own = { id: "custom-1", title: "Mine", system: `Write a summary in the work item's language; ${DEFAULT_TO_ENGLISH}.`, format: "text" } as unknown as PromptTemplateV2;
  expect(sys(own, "sv")).toContain(`; ${DEFAULT_TO_ENGLISH}.`);

  const noRule = { id: "custom-2", title: "Mine", system: "Write a summary of {{title}}.", format: "text" } as unknown as PromptTemplateV2;
  expect(sys(noRule, "sv")).toContain(SV); // FIELD_LANGUAGE_RULE is Boardmate's
  expect(sys(null, "sv", "Make it shorter")).toContain(SV); // the free-form base prompt
  // The user's own ad-hoc words stay as written, even when they contain the phrase.
  const adhoc = sys(null, "sv", `Translate it; ${DEFAULT_TO_ENGLISH} if unsure`);
  expect(adhoc).toContain(`The user's instruction: Translate it; ${DEFAULT_TO_ENGLISH} if unsure`);
  expect(adhoc).toContain(SV);
});
