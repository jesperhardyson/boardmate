// The hub's Project context tab (context/ProjectContextTab). Separate file so only that lazy part carries them.
import { tr } from "./en";
export const enContext = {
  "context.title": "Project context",
  "context.subtitle":
    "Text the assistant always reads in this project's chat and field suggestions. It applies to everyone in " +
    "the project and is sent to the AI model: don't write passwords, keys or personal data.",
  "context.label": "Instructions for the assistant",
  "context.saved": "Context saved",
  "context.noneSaved": "No project context saved yet",
  "context.placeholder": "Empty so far. Write freely or add an example.",
  "context.characters": "{n} characters",
  "context.unsaved": "Unsaved changes",
  "context.limitWarning": "The project rules quality check only reads the first {n} characters.",
  "context.helpTitle": "What can you write?",
  "context.helpHint": "Short, specific rules work best; the text is sent with every question.",
  "context.add": "Add",
  "context.addLabel": "Add {title}",
  "context.exTeams": "Teams and ownership",
  "context.exTeamsExample": "Team Payments owns the checkout flow and invoices.",
  "context.exSystems": "Systems and abbreviations",
  "context.exSystemsExample": "CP = the customer portal.",
  "context.exDone": "Acceptance criteria and Definition of Done",
  "context.exDoneExample": "Write the criteria as Given/When/Then.",
  "context.exWay": "Way of working",
  "context.exWayExample": "Two-week sprints; we use Story, Task and Bug.",
  "context.exAvoid": "Keep in mind and avoid",
  "context.exAvoidExample": "Keep answers short. Never suggest new Epics.",
} as const;

export type ContextStringKey = keyof typeof enContext;

export function t(key: ContextStringKey): string {
  return tr("context", key) ?? enContext[key];
}

export { fill } from "./en";
