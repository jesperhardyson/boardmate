// Work item card strings. Separate file so they ship with the lazy chunk and not
// the hub's initial script. `t` also takes the chat and shared keys.
import { tr } from "./en";
import { t as chatT, type ChatStringKey } from "./en-chat";

export { fill } from "./en";

export const enItem = {
  "item.open": "Open {type}",
  "item.newTab": "(opens in a new tab)",
  "item.expand": "Show work item",
  "item.more": "Show more",
  "item.less": "Show less",
  "item.sprint": "Sprint",
  "item.area": "Area",
  "item.assigned": "Assigned to",
  "item.priority": "Priority",
  "item.parent": "Parent",
  "item.changed": "Changed",
  "item.missing": "Missing: {list}",
  "item.askAc": "Suggest acceptance criteria",
  "item.askBreakdown": "Break down work item",
  "item.testSteps": "Test steps",
  "item.askAcText": "Suggest acceptance criteria for #{id}",
  "item.askBreakdownText": "Break down #{id}",
  "item.today": "today",
  "item.yesterday": "yesterday",
  "item.daysAgo": "{n} days ago",
  "item.missing.description": "description",
  "item.missing.acceptance": "acceptance criteria",
  "item.missing.repro": "repro steps",
  "item.missing.assignee": "assignee",
  "item.missing.sprint": "sprint",
} as const;

export type ItemStringKey = keyof typeof enItem;

export function t(key: ItemStringKey | ChatStringKey): string {
  return Object.hasOwn(enItem, key) ? (tr("item", key) ?? enItem[key as ItemStringKey]) : chatT(key as ChatStringKey);
}
