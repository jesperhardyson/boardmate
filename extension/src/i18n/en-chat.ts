// Chat strings (hub). `t` takes both these and the shared keys in en.ts.
import { en, t as baseT, type StringKey, tr } from "./en";

export { fill } from "./en";
// Field names live in field-names.ts (the field panel uses them without the chat strings).
export { FIELD_NAMES, fieldTitle, fieldLabel } from "./en-field-names";

export const enChat = {
  "chat.send": "Send",
  "chat.loadingCard": "Loading…",
  "chat.cardLoadFailed": "Couldn't load the card.",
  "chat.reload": "Reload",
  "chat.placeholder": "Ask about the project – type # for work items or @ for people",
  "chat.answerOwnWords": "Or answer in your own words…",
  "chat.stop": "Stop",
  "chat.stopped": "Response stopped.",
  "chat.interrupted": "Response interrupted.",
  "chat.typing": "The assistant is typing…",
  "chat.answerReady": "Answer ready",
  "chat.newConversation": "New conversation",
  "chat.contextActive": "Project context on",
  "chat.contextPill": "Project context",
  "chat.contextActiveTitle": "Answers follow the project's instructions on the Project context tab.",
  "chat.copy": "Copy response",
  "chat.saveQuestion": "Save as test question",
  "chat.questionSaved": "Saved as test question",
  "chat.copied": "Copied",
  "chat.copyFailed": "Couldn't copy",
  "chat.pathIteration": "Sprint {path} (opens in a new tab)",
  "chat.pathArea": "Area {path} (opens in a new tab)",
  // The empty state: a welcome naming the project and four starter cards (no type names, process agnostic).
  "chat.welcome": "What can I help with in {project}?",
  "chat.welcomePlain": "What can I help with?",
  "chat.welcomeSub": "Ask about work items, the wiki or the backlog. Changes are only suggested — you approve them.",
  "chat.starterSprint": "What's left in the sprint?",
  "chat.starterSprintSub": "Open work in the current sprint, by state",
  "chat.starterCriteria": "Find missing acceptance criteria",
  "chat.starterCriteriaSub": "Work items that still need criteria",
  "chat.starterCriteriaText": "What's missing acceptance criteria?",
  "chat.starterBreakdown": "Break down a work item",
  "chat.starterBreakdownSub": "Suggest child items you review before they're created",
  "chat.starterBreakdownText": "Break down #",
  "chat.starterWeek": "Summarize this week",
  "chat.starterWeekSub": "What changed in the project and who did it",
  "chat.starterWeekText": "Summarize this week's changes",
  // Under the composer; it is also the chat's AI label (AI transparency: labeled, may be wrong, verify).
  "chat.composerHint": "Enter to send · Shift+Enter for a new line · ↑ for earlier messages · ",
  "chat.aiNote": "AI-generated, can make mistakes — verify answers and check suggestions before you approve",
  "chat.mentionList": "Work items",
  "chat.traceCreated": "Created #{id} {title}.",
  "chat.traceMoved": "Moved {n} work items to {path}{failed}.",
  "chat.traceMovedOne": "Moved 1 work item to {path}{failed}.",
  "chat.traceMoveFailed": " ({m} failed)",
  "chat.traceLinkedChild": "Linked #{child} as child of #{parent}.",
  "chat.traceLinkedRelated": "Linked #{a} as related to #{b}.",
  "chat.traceUnlinked": "Removed the link between #{a} and #{b}.",
  "chat.traceMaybeCreated": "Creating \"{title}\" may have gone through — check in Azure DevOps before you try again.",
  "chat.writerLoadFailed": "Couldn't load the editing part — nothing was read or written. Reload the page and try again.",
  "chat.traceMaybeSaved": "The change to {field} on #{id} may have gone through — check in Azure DevOps before you try again.",
  "chat.nodeKindIteration": "iteration",
  "chat.nodeKindArea": "area",
  "chat.traceNodeCreated": "Created {kind} {path}.",
  "chat.traceNodeMaybeCreated": "Creating {kind} {path} may have gone through — check in Azure DevOps before you try again.",
} as const;

type All = typeof en & typeof enChat;

export type ChatStringKey = keyof All;

export function t(key: ChatStringKey): string {
  return Object.hasOwn(enChat, key) ? (tr("chat", key) ?? enChat[key as keyof typeof enChat]) : baseT(key as StringKey);
}

