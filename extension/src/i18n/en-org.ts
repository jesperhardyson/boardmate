// The organization settings page: the header, the panels' headings and summaries, Which projects and Project
// overview. Only the collection entry carries these strings.

export { fill } from "./en";

export const enOrg = {
  intro: "Settings for the whole organization. Projects set up the rest themselves.",
  badge: "Organization",

  // The panels' status pills: one vocabulary on both settings pages; the details are in the summary line.
  "pill.on": "On",
  "pill.off": "Off",
  "pill.attention": "Needs attention",

  "panel.ai": "AI connection",
  "panel.scope": "Which projects",
  "panel.overview": "Project overview",
  "panel.templates": "Organization prompt templates",

  "scope.off": "Projects decide",
  "scope.offDesc": "Each project turns on Boardmate in its own settings.",
  "scope.all": "All projects",
  "scope.allDesc": "On for all projects in the organization.",
  "scope.selected": "Selected projects",
  "scope.selectedDesc": "Only the projects you select below.",
  "scope.choices": "Projects Boardmate is on for",
  "scope.search": "Search projects …",
  "scope.searchLabel": "Search projects",
  "scope.selectAll": "Select all",
  "scope.selectNone": "Clear selection",
  "scope.none": "No projects found in the organization.",
  "scope.noMatch": "No projects match the search.",
  "scope.list": "Projects",

  "sum.aiShared": "Shared key · {provider} · {model}",
  /** A shared setting without a key: the organization's own server may need none. */
  "sum.aiSharedNoKey": "Shared setting · {provider} · {model}",
  "sum.aiPersonal": "No shared key · you use your own; others add theirs",
  "sum.aiNone": "Not set up · share a key, or each person adds their own",
  "sum.aiLoading": "Loading AI connection …",
  "sum.aiFailed": "Couldn't read the AI connection",
  "sum.aiKind.openai": "OpenAI",
  "sum.aiKind.azure-openai": "Azure OpenAI",
  "sum.aiKind.anthropic": "Anthropic",
  "sum.aiKind.openrouter": "OpenRouter",
  "sum.aiKind.openai-compatible": "OpenAI-compatible",
  "pill.aiOn": "Shared",
  "pill.aiOwn": "Own keys",
  "sum.scopeOff": "Projects decide · {n} turned it on themselves",
  "sum.scopeOffUnknown": "Projects decide",
  "sum.scopeAll": "All projects in the organization",
  "sum.scopeSelected": "Selected projects · {n} of {total} turned on by the organization",
  "sum.overview": "What each project has turned on",
  "sum.overviewLoading": "Loading project settings …",
  "sum.overviewFailed": "Couldn't read the project settings",
  "pill.overview": "{n} projects",
  "pill.overviewOne": "1 project",
  "pill.unknown": "Unknown",
  "sum.templates": "{n} templates · shown in all projects",
  "sum.templatesOne": "1 template · shown in all projects",
  "sum.templatesNone": "No custom templates · the standard templates are shown",

  "active.org": "By the organization",
  "active.project": "By the project",
  "active.off": "Off",
  "feature.insights": "Insights",
  "feature.generator": "Break down",
  "src.wiki": "Wiki",
  "src.repoDocs": "Repo",
  "src.code": "Code",
  unreadable: "Couldn't read",
  yes: "On",
  none: "—",

  "overview.intro": "Turned on: by the organization (Which projects) or by the project itself. Change the rest in the project's own settings.",
  "overview.caption": "Project overview",
  "overview.project": "Project",
  "overview.active": "Turned on",
  "overview.insights": "Insights",
  "overview.generator": "Break down",
  "overview.sources": "Sources",
  "overview.templates": "Templates",
  "overview.pairs": "{n} breakdowns",
  "overview.pairsOne": "1 breakdown",
  "overview.own": "{n} from project",
  "overview.hidden": "{n} hidden",
  "overview.hiddenOne": "1 hidden",
  "overview.newTab": "(opens in a new tab)",
  "overview.capped": "Showing the first {n} of {total} projects.",
  "overview.failed": "Couldn't read the project settings: {error}",
  "overview.loading": "Loading project settings …",
  "overview.empty": "No projects found in the organization.",
} as const;

export type OrgStringKey = keyof typeof enOrg;

export function t(key: OrgStringKey): string {
  return enOrg[key];
}
