// The project settings panels Insights, Break down work item, Sources and Fields and roles.
// Only the panels' lazy chunks import the file, so the startup script doesn't carry it.
import { tr } from "./en";
import { localize } from "./localize";
import type { SourceStatus } from "@boardmate/shared";

export { fill } from "./en";

export const enPanels = {
  "insights.enabled": "Insights is on for the project",
  "insights.hint": "Spec health, decisions and open questions in the work item's side panel. Off: the row disappears from the More actions menu.",
  "insights.rules": "Rule checks · instant",
  "insights.ai": "AI checks · on analysis",
  "insights.types": "Applies to types",
  "insights.typesHint": "Insights only shows on selected types. If all are selected, new types are included too.",
  "insights.typesLoading": "Loading the project's types …",
  "insights.typesFailed": "Couldn't read the project's types, so Insights applies to all types.",

  "gen.intro":
    "Pick what each type can be broken down into. Every pair the backlog levels allow is on until you save a choice. The \"Break down work item\" tab shows on types with at least one pair turned on. Nothing is created until someone picks suggestions.",
  "gen.pairsHint":
    "The pairs come from the project's backlog levels: each level can be broken down into the level below. Test cases are linked with \"Tested By\" instead of as children.",
  "gen.child": "child",
  "gen.tests": "tested by",
  "gen.allOn": "Turn all on",
  "gen.allOff": "Turn all off",
  "gen.none": "Couldn't read any work item types from the project's backlog levels.",
  "gen.max": "Suggestions per run",
  "gen.inherit": "Inherit area and sprint",
  "gen.inheritHint": "Off: children go to the project's root area and root iteration.",
  "gen.missing":
    "Don't see a type? It isn't on any backlog level, or the level is hidden in the team's backlog settings. The pairs come from the backlog levels of the project's default team; changes to the team's settings show up here within a few minutes.",
  "gen.hiddenLevel": "{types} isn't shown: the {level} level is hidden in the team's backlog settings.",
  "gen.bugsAsTasks": "Bugs are managed with tasks in the project, so {types} can't be broken down.",
  "gen.bugsOff": "Bugs aren't shown on the team's backlog, so {types} isn't among the pairs.",

  "src.intro": "What the assistant can read when it answers in the chat. It always reads with the user's own permissions, so no one sees more than in Azure DevOps.",
  "src.wiki": "Wiki",
  "src.wikiEmpty": "On · no wiki yet",
  "src.wikiDesc": "The project wiki and published code wikis. Answers show which page they're based on.",
  "src.repoDocs": "Repo docs",
  "src.repoDocsDesc": "Markdown files (.md) in the project's repos. Off by default, since docs in repos sometimes contain sensitive information.",
  "src.found": "Found in the project",
  "src.foundLoading": "Searching the project …",
  "src.foundFailed": "Couldn't read the list right now.",
  "src.foundNone": "Nothing found.",
  "src.projectWiki": "project wiki",
  "src.codeWiki": "code wiki",
  "src.pages": "{n} pages",
  "src.pagesOne": "1 page",
  "src.pagesMore": "more than {n} pages",
  "src.pagesUnknown": "couldn't read the pages",
  "src.mdFiles": "{n} .md files",
  "src.mdFilesOne": "1 .md file",
  "src.mdFilesNone": "no .md files",
  "src.mdFilesMore": "more than {n} .md files",
  "src.mdFilesUnknown": "couldn't read",
  "src.moreRepos": "+ {n} more repos",
  "src.codeTitle": "Code and pull requests",
  "src.codeDesc": "Read only. The assistant can answer about pull requests, reviewers and code, but never changes anything.",
  "src.codeFailed": "Couldn't read the code settings.",
  "src.repos": "Repos the assistant may read",
  "src.allRepos": "All repos in the project",
  "src.chosenRepos": "Selected repos",
  "src.reposLoading": "Loading repos …",
  "src.parts": "What can be read",
  "src.pr": "Pull requests (title, description, reviewers, comments)",
  "src.files": "Files and code search",
  "src.diff": "Changes in a pull request (diff)",
  "src.diffHint": "Off by default: sends lines of code to the AI model.",
  "src.footer": "Everything that's read is sent to the AI model as input for the answer. Turn off anything that shouldn't leave Azure DevOps.",

  "fields.intro":
    "Tells the assistant and the templates which field is which, so custom processes and custom fields work. Suggestions come from the type's standard fields or the field name; only change them where they're wrong.",
  "fields.legendSuggested": "Suggested",
  "fields.legendOwn": "Custom choice",
  "fields.legendNone": "— = the type has no such field",
  "fields.stateSuggested": "Suggested",
  "fields.stateOwn": "Customized",
  "fields.showAll": "Show all types ({n} hidden)",
  "fields.hint": "Click a field to choose another one or \"None\".",
  "fields.loading": "Loading the project's fields …",
  "fields.loadFailed": "Couldn't read the project's fields right now. Try again in a moment.",
  "fields.reset": "Reset",
  "fields.resetLabel": "Reset {type} to the suggestions",
  "fields.cell": "{role} for {type}: {value}",
  "fields.cellSuggested": "suggested",
  "fields.cellOwn": "custom choice",
  "fields.pickerTitle": "{role} for {type}",
  "fields.suggestion": "Suggested: {name}",
  "fields.noSuggestion": "Suggested: no field",
  "fields.noneOption": "None",
  "fields.close": "Close",
  "fields.role.description": "Description",
  "fields.role.acceptance": "Acceptance criteria",
  "fields.role.repro": "Repro steps",
  "fields.role.priority": "Priority",
  "fields.role.size": "Size",
} as const;

export type PanelsStringKey = keyof typeof enPanels;

export function t(key: PanelsStringKey): string {
  return tr("settings-panels", key) ?? enPanels[key];
}

/** The source's status pill (S2: On / Off, or what stands in the way). */
export const SOURCE_STATUS: Record<SourceStatus | "off", string> = /* @__PURE__ */ localize("settings-panels", "SOURCE_STATUS", {
  active: "On",
  "pending-approval": "Pending approval",
  "basic-search": "Basic search",
  unavailable: "Unavailable",
  off: "Off",
});

/** The explanation under the badge (only where the badge isn't enough). */
export const SOURCE_STATUS_HINT: Partial<Record<SourceStatus, string>> = /* @__PURE__ */ localize("settings-panels", "SOURCE_STATUS_HINT", {
  "pending-approval": "An administrator needs to approve the permission before the assistant can read the source.",
  "basic-search": "The search service is missing, so search is more basic.",
});
