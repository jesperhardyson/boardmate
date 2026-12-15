import { DEFAULT_TEMPLATES, type Feature } from "@boardmate/shared";
import type { PromptTemplate } from "./prompt-library";

/** The text format's rule. "Answer ONLY, no introduction" is in the user message (buildUserMessage), once. */
export const OUTPUT_RULES =
  "The input may contain HTML formatting (e.g. <div>, <p>): write clean, readable text, never HTML tags, and no headings.";

const toPromptTemplate = (t: (typeof DEFAULT_TEMPLATES)[number]): PromptTemplate => ({
  id: t.id,
  feature: t.feature,
  title: t.title,
  description: t.description,
  system: t.system,
  format: t.format,
  ...(t.example !== undefined ? { example: t.example } : {}),
  ...(t.target !== undefined ? { target: t.target } : {}),
});

/** The whole default catalog by id.
 * The only source of the instruction when a client runs a default id. */
export const DEFAULTS_BY_ID: ReadonlyMap<string, PromptTemplate> = new Map(
  DEFAULT_TEMPLATES.map((t) => [t.id, toPromptTemplate(t)]),
);

/** The fallback per feature when no template is chosen (old clients, writing mode without a template):
 * the four original templates, so that the fallback does not change behavior. Does not cover
 * `writing-mode` (uses the user's ad hoc prompt). */
const FALLBACK_IDS: Partial<Record<Feature, string>> = {
  description: "default-description",
  acceptance: "default-acceptance",
  repro: "default-repro",
  summary: "default-summary",
};

export const DEFAULTS: Partial<Record<Feature, PromptTemplate>> = Object.fromEntries(
  Object.entries(FALLBACK_IDS).map(([feature, id]) => [feature, DEFAULTS_BY_ID.get(id)!]),
);
