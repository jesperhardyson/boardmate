// Strings for the Standard templates group in the project's Prompt templates. Separate file: only the lazy
// group (prompts/StandardTemplatesGroup.tsx) imports it, so the settings page's
// startup script doesn't carry it. `fill` is a copy of en.ts's: importing it from there makes en.ts
// a shared chunk of its own in the settings page's startup script (~0.1 KB gzip).

import { STANDARD_TEMPLATE_META } from "@boardmate/shared/src/standard-templates";

/**
 * The standard templates' titles and descriptions, by id, for the translations (STANDARD_NAMES.<id>.title). The English
 * text is in shared/src/standard-templates.ts; prompts/standard-templates.ts reads the translation.
 */
export const STANDARD_NAMES: Readonly<Record<string, { title: string; description: string }>> = Object.fromEntries(
  STANDARD_TEMPLATE_META.map((m) => [m.id, { title: m.title, description: m.description }]),
);

/** Replaces `{name}` with the value; unknown names are left as they are. */
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? values[k]! : m));
}

export const enStandard = {
  "std.intro":
    "Ready-made templates that come with Boardmate. They show in the field panel for the work item types they apply to. Hide the ones the project doesn't need, or copy one as a starting point for a project template.",
  "std.none": "No standard templates match the filter.",
  "std.allTypes": "All types",
  "std.textOnly": "Text only",
  "std.hidden": "Hidden",
  "std.show": "Details",
  "std.hide": "Hide",
  "std.unhide": "Show",
  "std.copy": "Copy",
  "std.applies": "Applies to",
  "std.appliesTypes": "{categories} — in the project: {types}",
  "std.target": "Writes to",
  "std.targetRole": "{field} (or the field the field mapping sets for the type)",
  "std.targetFallback": "{field}, otherwise {fallback} (via the field mapping)",
  "std.targetNone": "No field — the response is shown as text to copy",
  "std.format": "Format",
  "std.variables": "Input",
  "std.instruction": "Instruction",
  "std.example": "Example (style and form only)",
  "std.readOnly": "Standard templates can't be changed. Copy the template to make the project's version.",
  "cat.Microsoft.RequirementCategory": "Requirement",
  "cat.Microsoft.BugCategory": "Bug",
  "cat.Microsoft.TaskCategory": "Task",
  "cat.Microsoft.FeatureCategory": "Feature",
  "cat.Microsoft.EpicCategory": "Epic",
  "cat.Microsoft.TestCaseCategory": "Test case",
} as const;

export type StandardStringKey = keyof typeof enStandard;

export function t(key: StandardStringKey): string {
  return globalThis.__bmStrings?.["standard-templates"]?.[key] ?? enStandard[key];
}
