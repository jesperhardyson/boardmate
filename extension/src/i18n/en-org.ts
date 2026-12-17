// The organization settings page: the header, the panels' headings and summaries, Which projects and Project
// overview. Only the collection entry carries these strings.
import { tr } from "./en";

export { fill } from "./en";

export const enOrg = {
  // {scope}: "organization" on Azure DevOps Services, "collection" on Server (scope.services / scope.server);
  // {Scope} is the same word capitalized (the badge).
  intro: "Settings for the whole {scope}. Projects set up the rest themselves.",
  "scope.services": "organization",
  "scope.server": "collection",
  "badge.services": "Organization",
  "badge.server": "Collection",

  // The panels' status pills: one vocabulary on both settings pages; the details are in the summary line.
  "pill.on": "On",
  "pill.off": "Off",
  "pill.attention": "Needs attention",

  "panel.ai": "AI connection",
  "panel.scope": "Which projects",
  "panel.overview": "Project overview",
  "panel.templates": "{Scope} prompt templates",
  "panel.language": "Language",

  "scope.off": "Projects decide",
  "scope.offDesc": "Each project turns on Boardmate in its own settings.",
  "scope.all": "All projects",
  "scope.allDesc": "On for all projects in the {scope}.",
  "scope.selected": "Selected projects",
  "scope.selectedDesc": "Only the projects you select below.",
  "scope.choices": "Projects Boardmate is on for",
  "scope.search": "Search projects …",
  "scope.searchLabel": "Search projects",
  "scope.selectAll": "Select all",
  "scope.selectNone": "Clear selection",
  "scope.none": "No projects found in the {scope}.",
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
  "sum.scopeAll": "All projects in the {scope}",
  "sum.scopeSelected": "Selected projects · {n} of {total} turned on by the {scope}",
  "sum.overview": "What each project has turned on",
  "sum.overviewLoading": "Loading project settings …",
  "sum.overviewFailed": "Couldn't read the project settings",
  "pill.overview": "{n} projects",
  "pill.overviewOne": "1 project",
  "pill.unknown": "Unknown",
  "sum.templates": "{n} templates · shown in all projects",
  "sum.templatesOne": "1 template · shown in all projects",
  "sum.templatesNone": "No custom templates · the standard templates are shown",
  "sum.language": "Boardmate's pages, and the AI's answers when the text shows no language",
  "org.language": "Language for everyone in the {scope}",
  "org.languageHint":
    "Boardmate's pages show in this language, and the AI answers in it when the work item's text shows no language. Applies to everyone in the {scope}. Reload the page to see the change.",

  "active.org": "By the {scope}",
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

  "overview.intro": "Turned on: by the {scope} (Which projects) or by the project itself. Change the rest in the project's own settings.",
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
  "overview.empty": "No projects found in the {scope}.",

  // The Environment card: where the page runs and whether what Boardmate needs is there. Never stored.
  "env.title": "Environment",
  "env.head.services": "Azure DevOps Services · organization {name}",
  "env.head.server": "Azure DevOps Server · collection {name}",
  "env.headNoName.services": "Azure DevOps Services",
  "env.headNoName.server": "Azure DevOps Server",
  "env.allOk": "Everything Boardmate needs is available",
  "env.reach.services": "Organization reachable",
  "env.reach.server": "Collection reachable",
  "env.search": "Search",
  "env.analytics": "Analytics",
  "env.ok": "Available",
  "env.missing": "Missing",
  "env.unknown": "Couldn't be checked",
  "env.checking": "Checking …",
  "env.why.searchMissing": "Search isn't available. Code search needs the Search extension; wiki and work item search fall back to simpler searches.",
  "env.why.analyticsMissing": "Sprint history and flow metrics are unavailable without Analytics.",
  "env.why.unsupportedVersion": "This server's Analytics doesn't support the OData version Boardmate uses.",
  "env.why.notAllowed": "You may not have permission to check this.",
  "env.why.network": "Couldn't reach it.",
  "env.why.notLoaded": "The check couldn't run. Reload the page to try again.",
  "env.why.status": "Azure DevOps answered with an error ({status}).",
  "env.why.notChecked": "Not checked because the {scope} couldn't be reached.",
  "env.why.noAddress": "Couldn't find the {scope}'s address.",
} as const;

export type OrgStringKey = keyof typeof enOrg;

export function t(key: OrgStringKey): string {
  return tr("org", key) ?? enOrg[key];
}
