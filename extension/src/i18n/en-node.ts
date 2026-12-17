// Strings for the node card and node writer (new iteration/new area). Separate file
// so they ship with the lazy chunk and not the hub's initial script.
// `t` also takes the chat and shared keys.
import { tr } from "./en";
import { t as chatT, type ChatStringKey } from "./en-chat-lazy";

export { fill } from "./en";

export const enNode = {
  "chat.nodeTitleIteration": "Suggestion: New iteration",
  "chat.nodeTitleArea": "Suggestion: New area",
  "chat.nodePathLabel": "Path",
  "chat.nodeNameLabel": "Name",
  "chat.nodeStartLabel": "Start date",
  "chat.nodeFinishLabel": "End date",
  "chat.nodeAddToTeam": "Add to team {team}'s sprints",
  "chat.nodeCreated": "✓ Created",
  "chat.nodeForbidden": "You don't have permission to create sprints or areas in the project.",
  "chat.nodeExists": "One with that name already exists.",
  "chat.nodeMaybeCreated": "The sprint or area may have been created — check in Azure DevOps before you try again.",
  "chat.nodeTeamFailed": "Created, but couldn't be added to the team's sprints: {error}",
  "chat.nodeCreateFailed": "couldn't create ({status})",
  "chat.nodeUnexpected": "unexpected response from Azure DevOps",
  "chat.nodeNoResponse": "Azure DevOps didn't respond",
  "chat.nodeCancelled": "discarded — nothing was created",
} as const;

export type NodeStringKey = keyof typeof enNode;

export function t(key: NodeStringKey | ChatStringKey): string {
  return Object.hasOwn(enNode, key) ? (tr("node", key) ?? enNode[key as NodeStringKey]) : chatT(key as ChatStringKey);
}
