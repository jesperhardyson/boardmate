// The organization page's setup checklist. Only the checklist's lazy chunk imports the file: the startup script
// doesn't carry it once the organization is set up.
import { tr } from "./en";

export { fill } from "./en";

export const enOrgSetup = {
  "setup.title": "Set up Boardmate",
  "setup.progress": "{n} of 3 done",
  "setup.ai": "Choose how people reach AI",
  "setup.aiSub": "Share one key with everyone, or let each person add their own. Takes a couple of minutes.",
  "setup.scope": "Choose which projects",
  "setup.scopeSub": "Every project, selected ones, or let each project decide.",
  "setup.env": "Environment check",
  "setup.envSub": "Search and Analytics available",
  "setup.done": "Done",
  "setup.todo": "Not done yet",
} as const;

export type OrgSetupStringKey = keyof typeof enOrgSetup;

export function t(key: OrgSetupStringKey): string {
  return tr("org-setup", key) ?? enOrgSetup[key];
}
