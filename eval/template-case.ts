// A template eval case (template-cases.json) and its template: shared by the eval script and its tests, so the tests
// never import the script (which runs the eval, at the provider's cost, when loaded).
import { DEFAULT_TEMPLATES, type CompleteTarget, type TemplateFormat } from "@boardmate/shared";
import type { PromptTemplateV2 } from "@boardmate/shared/src/ai/engine/prompts/prompt-library";
import type { TemplateExpect } from "./template-checks";

export interface TemplateCase {
  name: string;
  /** The case's template, or `defaultTemplate`: the id of a default template. */
  template?: Pick<PromptTemplateV2, "system"> & Partial<Pick<PromptTemplateV2, "format" | "example" | "target" | "targets">>;
  defaultTemplate?: string;
  format: TemplateFormat;
  /** Several fields: reference names and display names, as the client sends them. */
  targets?: CompleteTarget[];
  values: Record<string, string>;
  /** The template's wiki pages, as the engine would read them from the wiki. */
  wiki?: string;
  expect: TemplateExpect;
}

/** The case's template: the default template with that id, otherwise the template in the case. */
export function caseTemplate(c: TemplateCase): PromptTemplateV2 {
  const standard = DEFAULT_TEMPLATES.find((t) => t.id === c.defaultTemplate);
  if (standard) return { ...standard };
  if (!c.template) throw new Error(`the case "${c.name}" has no template`);
  return { id: `eval:${c.name}`, feature: "description", title: c.name, description: "", ...c.template };
}
