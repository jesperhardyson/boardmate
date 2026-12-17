// Admin page strings for prompt templates: the editor's fields, the example template,
// the formats and the variables' explanations. Only the settings pages (project and organization) import
// the file, so the hub and the field panel don't carry it. Written for an admin without an
// AI background: short sentences, no jargon.
import { tr } from "./en";
import { localize } from "./localize";
import type { FixedVariable } from "@boardmate/shared";

export { fill } from "./en";

export const enTemplates = {

  "example.title": "Description as bullets",
  "example.description": "Summarizes the work item as a short bulleted list.",
  "example.system":
    "Write a short description of the work item as a bulleted list. Start from the title ({{title}}) " +
    "and the current description ({{description}}). Include what needs to be done, why it's needed and " +
    "what's important to keep in mind. One bullet per line, at most six bullets. Don't make up anything " +
    "that isn't in the input.",
  "example.example":
    "Users can export the list of active work items to a file\n" +
    "The export uses the selection shown in the list\n" +
    "The file contains the ID, title, state and assignee\n" +
    "The export doesn't change any work items",

  "format.text": "Text",
  "format.list": "Bulleted list",
  "format.formatted": "Formatted",
  "format.checklist": "Checklist (review)",

  "standard.copyTitle": "{title} (copy)",
  "standard.copyTextOnly": "The standard template only shows text. A custom template always writes to a field — choose which one.",
  "standard.copyTypes": "The project's types for the standard template are unknown, so the copy applies to all types.",

  "editor.format": "Format",
  "editor.formatLocked": "The field only takes plain text, so the format is Text.",
  "editor.formatUnknown": "Unknown field: if it only takes plain text, the response is written as text.",
  "editor.example": "Example response",
  "editor.exampleHint": "Shown to the AI as a model. Never written to the field.",
  "editor.insertFields": "Project fields",
  "editor.fieldsAll": "All types",
  "editor.fieldsStandard": "Standard fields",
  "editor.customField": "Other field (reference name)…",
  "editor.customRef": "Reference name",
  "editor.customRefInvalid": "Invalid reference name. Write, for example, Custom.Risk.",
  "editor.unknownOne": "Unknown variable: {list}. It's sent as plain text, check the spelling.",
  "editor.unknownMany": "Unknown variables: {list}. They're sent as plain text, check the spelling.",
  "editor.count": "{n} characters",
  "editor.countLong": "Over about 1,000 characters. Local models follow short instructions better.",
  "editor.targets": "Fields",
  "editor.targetsHint": "Choose 2–4 fields. Suggestions are applied field by field.",
  "editor.reviewHint": "The review never writes to the work item. The response is shown as a checklist.",
  "editor.wikiRemove": "Remove {title}",
  "editor.wikiUnavailable": "Couldn't load the wiki pages.",

} as const;

/** One sentence per fixed variable. The type requires every variable to be explained. */
export const VARIABLE_HELP: Readonly<Record<FixedVariable, string>> = /* @__PURE__ */ localize("templates", "VARIABLE_HELP", {
  title: "The work item's title.",
  type: "The work item's type, for example Bug.",
  status: "The work item's state.",
  tags: "The work item's tags.",
  iteration: "The iteration the work item is in.",
  area: "The area the work item belongs to.",
  assigned_to: "The person the work item is assigned to.",
  description: "The description, as text.",
  acceptance_criteria: "The acceptance criteria, as text.",
  repro_steps: "The repro steps, as text.",
  field: "What's in the field the template writes to.",
  parent: "The parent's type, title and description.",
  children: "The children's type, title and state (at most 20).",
  comments: "The five most recent comments.",
  wiki: "Pinned wiki pages (the template's wiki pages). They're included even without the variable; it only controls where.",
  project_context: "The project context. It's always included; the variable only controls where.",
});

export type TemplatesStringKey = keyof typeof enTemplates;

export function t(key: TemplatesStringKey): string {
  return tr("templates", key) ?? enTemplates[key];
}
