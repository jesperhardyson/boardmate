// The Help view's labels. The rows and links themselves are in help/help-content.ts. Separate file so only Help's lazy
// chunk carries them; importing en-hub.ts here instead would split it into a chunk of its own and cost more than it saves.
import { tr } from "./en";
export const enHelp = {
  "help.title": "Help",
  "help.lead":
    "Boardmate lives in several places in Azure DevOps. Here's what you can do in each one. All AI content is labeled, and nothing changes until you approve it.",
  "help.search": "Search help",
  "help.clear": "Clear search",
  "help.guide": "Guide",
  "help.guideFor": "{title} guide",
  "help.open": "Open {title}",
  "help.newTab": "(opens in a new tab)",
  "help.stuck": "Stuck?",
  "help.docs": "Documentation",
  "help.stillNeed": "Still need help?",
  "help.feedback": "Send feedback",
  "help.orEmail": "Or email",
  "help.about": "About Boardmate",
  "help.version": "Version {version}",
  "help.changelog": "Changelog",
  "help.sourceCode": "Source code on GitHub",
  "help.result": "{n} result for “{q}”",
  "help.results": "{n} results for “{q}”",
  "help.resultNone": "No results for “{q}”",
  "help.emptyTitle": "Nothing on this page matches",
  "help.emptyHint": "Try another word, or look in the documentation. You can also ask in Chat.",
  "help.browseDocs": "Browse the documentation",
  "help.askChat": "Ask in Chat",
} as const;

export type HelpStringKey = keyof typeof enHelp;

export function t(key: HelpStringKey, values: Record<string, string | number> = {}): string {
  return (tr("help", key) ?? enHelp[key]).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
}
