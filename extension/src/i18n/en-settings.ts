// The project settings shell: the header, Activation,
// the panels' headings and summaries and the shared save bar. Only the settings page's startup script
// imports the file; the panels' own text lives in their lazy files (en-settings-panels.ts and others).
import { tr } from "./en";
import { t as lazyT, type LazyPanelStringKey } from "./en-lazy-panel";

export { fill } from "./en";

export const enSettings = {
  intro: "Settings for this project. Expand a section to change it.",
  "activation.title": "Activation",
  "activation.on": "Boardmate is on for the project: the chat, the field panel, Insights and Break down work item.",
  "activation.off": "Off for the project.",
  "activation.switch": "Boardmate on for the project",
  "activation.org":
    "Turned on for this project by the organization. The project setting is used if the organization stops turning on the project.",
  "activation.offNote":
    "Boardmate is off for the project. The settings below are saved but not used until you turn it on again.",

  "panel.insights": "Insights",
  "panel.generator": "Break down work item",
  "panel.sources": "Sources",
  "panel.templates": "Prompt templates",
  "panel.fields": "Fields and roles",

  "pill.on": "On",
  "pill.off": "Off",
  "pill.unknown": "Unknown",
  "pill.suggested": "Suggested",
  "pill.custom": "Customized",

  "sum.loadFailed": "Couldn't read the settings",
  "sum.insightsOff": "Off",
  "sum.insights": "{n} checks · {types}",
  "sum.allTypes": "all types",
  "sum.moreTypes": "{list} +{n}",
  "sum.generator": "{n} of {total} pairs on",
  "sum.generatorNone": "No breakdowns found in the project's backlog levels",
  "sum.sources": "{n} of {total} on · {code}",
  "sum.codeOn": "code on ({repos})",
  "sum.codeOff": "code off",
  "sum.reposAll": "all repos",
  "sum.reposNone": "no repos",
  "sum.reposOne": "1 repo",
  "sum.repos": "{n} repos",
  "sum.templates": "{std} standard · {org} from the organization · {own} project · {hidden} hidden",
  "sum.templatesOne": "{std} standard · {org} from the organization · {own} project · 1 hidden",
  "sum.templatesNoOrg": "{std} standard · {own} project · {hidden} hidden",
  "sum.templatesNoOrgOne": "{std} standard · {own} project · 1 hidden",
  "sum.fields": "Types: {types} · custom choices: {own}",
  "sum.fieldsNoTypes": "Custom choices: {own}",

  "save.none": "No unsaved changes",
  "save.one": "1 unsaved change",
  "save.many": "{n} unsaved changes",
  "save.undo": "Undo",
  "save.save": "Save",
  "save.saving": "Saving …",
  "save.saved": "Saved ✓",
  "save.failed": "Not saved: {list}. Everything else is saved.",
  "save.failedAll": "Not saved: {list}.",
  "save.failedPart": "{section} ({error})",
  "section.enabled": "Activation",
  "section.hidden": "Hidden templates",
} as const;

export type SettingsStringKey = keyof typeof enSettings | LazyPanelStringKey;

export function t(key: SettingsStringKey): string {
  return Object.hasOwn(enSettings, key)
    ? (tr("settings", key) ?? enSettings[key as keyof typeof enSettings])
    : lazyT(key as LazyPanelStringKey);
}
