// Field panel strings (the work item form's AI panel): the template list in the startup script. `t` takes both these
// and the shared keys in en.ts; the child generator and the hub don't carry them. The run view's strings are in
// en-panel-run.ts (the lazy chunk), since an object's keys aren't tree-shaken.
import { en, enForm, t as baseT, type StringKey, tr } from "./en";

export { fill } from "./en";

export const enPanel = {
  "panel.search": "Search templates",
  "panel.searchPlaceholder": "Search templates…",
  "panel.favoritesOnly": "Show favorites only",
  "panel.more": "More actions",
  "panel.insights": "Insights",
  "panel.insightsShort": "{n} to fix",
  "panel.view": "View",
  "panel.viewCards": "Cards",
  "panel.viewList": "List",
  "panel.sort": "Sort",
  "panel.sortDefault": "Default order",
  "panel.sortRecent": "Recently used",
  "panel.manage": "Manage templates",
  "panel.feedback": "Send feedback",
  "panel.newTab": "(opens in a new tab)",
  "panel.favorites": "Favorites",
  "panel.allTemplates": "All templates",
  "panel.run": "Run {title}",
  "steps.write": "Write test steps",
  "steps.improve": "Improve test steps",
  "steps.field": "Steps",
  "steps.saveFirst": "Save the work item first, then write test steps.",
  "panel.favAdd": "Add {title} to favorites",
  "panel.favRemove": "Remove {title} from favorites",
  "panel.noTemplates": "No templates available for this form.",
  "panel.noFavorites": "No favorites yet — star a card.",
  "panel.noMatches": "No templates match the search.",
  "run.back": "All templates",
  "panel.textOnly": "Text only",
  "panel.brand": "Boardmate",
  "panel.insightsPill": "Insights · {n} to fix",
  "provenance.standard": "Standard",
  "provenance.project": "Project template",
  "provenance.org": "Organization template",
  // The work item belongs to another project than the page's (the page's settings and templates don't apply).
  "panel.otherProject": "Boardmate isn't available for work items from another project.",
  "panel.retry": "Try again",
} as const;

type All = typeof en & typeof enForm & typeof enPanel;

export type PanelStringKey = keyof All;

export function t(key: PanelStringKey): string {
  return Object.hasOwn(enPanel, key) ? (tr("panel", key) ?? enPanel[key as keyof typeof enPanel]) : baseT(key as StringKey);
}
