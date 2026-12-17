import { STANDARD_TEMPLATE_META } from "@boardmate/shared/src/standard-templates";
import type { PanelTemplate } from "../workitem/panel-data";
import { standardName } from "./standard-names";

/**
 * The standard templates in the field panel: only the metadata (`shared/src/standard-templates.ts`), never
 * the instructions — they stay in the engine (lazy), which takes them from its own catalog when the panel
 * sends the template's `templateId`. The variables are in the metadata, so the panel knows which
 * form values to send. Categories, targets and "text only" are decided in `templatesForFields`.
 */
export const STANDARD_TEMPLATES: readonly PanelTemplate[] = STANDARD_TEMPLATE_META.map((t) => ({
  id: t.id,
  feature: t.feature,
  title: t.title,
  description: t.description,
  format: t.format,
  ...(t.target ? { target: t.target } : {}),
  ...(t.fallbackTarget ? { fallbackTarget: t.fallbackTarget } : {}),
  ...(t.categories ? { categories: t.categories } : {}),
  variables: { fixed: [...t.variables], fields: [], unknown: [] },
  provenance: "standard",
}));

/** A panel template with a standard template's name in the page's language; other templates as they are. Call it
 * after the language is set. */
export const inPageLanguage = (t: PanelTemplate): PanelTemplate =>
  t.provenance === "standard" ? { ...t, title: standardName(t, "title"), description: standardName(t, "description") } : t;
