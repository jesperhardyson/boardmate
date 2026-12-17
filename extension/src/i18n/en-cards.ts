// Strings for the proposal cards and pickers. Separate file so they ship with the
// lazy card chunks and not the hub's initial script. `t` also takes the chat and
// shared keys.
import { tr } from "./en";
import { t as chatT, type ChatStringKey } from "./en-chat-lazy";
import { enPicker, t as pickerT, type PickerStringKey } from "./en-picker";

export { fill } from "./en";

export const enCards = {
  "chat.batchTitle": "{n} new work items",
  "chat.editDetails": "Edit details",
  "chat.pathMissing": "Not in the project",
  "chat.createN": "Create {n}",
  "chat.rejectAll": "Discard all",
  // The create card's header menu: one sprint for all rows (replaces "Set for selected").
  "chat.forAll": "For all:",
  "chat.noSprint": "No sprint",
  "chat.titleHint": "Click a title to edit it",
  "chat.and": "and",
  "chat.differs": "Differs",
  "chat.unusualHierarchy": "Unusual hierarchy: {type} under {parent}",
  "chat.progress": "{done} of {total} done",
  "chat.batchRejected": "Discarded — nothing was created",
  // K5: many new work items.
  "chat.selectAll": "Select all",
  "chat.selectNone": "None",
  "chat.groupToggle": "Show the work items under #{id}",
  "chat.groupPick": "Include all under #{id}",
  "chat.createSum": "{n} work items",
  "chat.createSumUnder": "{n} work items under #{id}",
  "chat.createSumArea": " · Area: {area}",
  "chat.creatingN": "Creating… {done} of {total} · don't close the tab",
  "chat.retryFailed": "Retry failed",
  // K6: the change table (the move card and plans of bulk changes).
  "chat.changeShow": "Show",
  "chat.changeAll": "All",
  "chat.changeSelectAll": "Select all changes",
  "chat.changeInclude": "Include {item}, {field}",
  "chat.changeItem": "Work item",
  "chat.changeField": "Field",
  "chat.changeChange": "Change",
  "chat.changeResult": "Result",
  "chat.changeFailed": "Failed · {error}",
  "chat.changeSum": "{done} done · {failed} failed",
  // Several field changes in one answer (FieldGroupCard).
  "chat.fieldGroupTitle": "{n} changes on {m} work items",
  "chat.fieldGroupTitleOne": "{n} changes on 1 work item",
  "chat.applyN": "Apply {n}",
  // Phase D: a decided card stays in the conversation; its buttons give way to a status line.
  "card.applied": "Applied",
  "card.partial": "Partly applied",
  "card.discarded": "Discarded",
  "card.replaced": "Replaced by a newer suggestion",
  "card.expired": "Not applied — suggestion expired",
  "card.uncertain": "May have been applied — check Azure DevOps",
  // The one-line summary of an older card (more than 30 in the conversation).
  "card.kind.field": "Field change",
  "card.kind.create": "New work items",
  "card.kind.move": "Move",
  "card.kind.link": "Link",
  "card.kind.node": "New iteration or area",
  "card.kind.plan": "Plan",
  "card.kind.comment": "Comment",
  "card.kind.artifact-link": "Artifact link",
  "card.kind.test-cases": "Test cases",
  "card.kind.test-suite": "Test suite",
  "card.kind.wiki-page": "Wiki page",
  "card.kind.analytics-chart": "Chart",
  "card.kind.question-card": "Questions",
  // The assistant's structured questions (ask_user).
  "card.answered": "Answered",
  "card.chat": "Answered in the chat",
  "card.cancelled": "Cancelled",
} as const;

export type CardsStringKey = keyof typeof enCards;

export function t(key: CardsStringKey | PickerStringKey | ChatStringKey): string {
  if (Object.hasOwn(enCards, key)) return tr("cards", key) ?? enCards[key as CardsStringKey];
  if (Object.hasOwn(enPicker, key)) return pickerT(key as PickerStringKey);
  return chatT(key as ChatStringKey);
}
