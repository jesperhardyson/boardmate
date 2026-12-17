// Plan card strings. Separate file so they ship with the lazy chunk and not the
// hub's initial script. `t` also takes the chat and shared keys.
import { tr } from "./en";
import { t as chatT, type ChatStringKey } from "./en-chat-lazy";

export { fill } from "./en";

export const enPlan = {
  // The header: a small eyebrow and the plan's summary (afterwards: the outcome).
  "plan.eyebrow.review": "Plan · {n} steps",
  "plan.eyebrow.running": "Plan · running",
  "plan.eyebrow.finished": "Plan · done",
  "plan.eyebrow.reloaded": "Plan · interrupted",
  // K6: a plan of only bulk changes, shown as one table.
  "plan.eyebrow.changes": "{n} changes on {m} work items",
  // Summary chips ("|": one | many), counted on what is selected.
  "plan.chip.sprint": "{n} sprint to create|{n} sprints to create",
  "plan.chip.area": "{n} area to create|{n} areas to create",
  "plan.chip.create": "{n} work item to create|{n} work items to create",
  "plan.chip.move": "{n} work item to move|{n} work items to move",
  "plan.chip.field": "{n} field to change|{n} fields to change",
  "plan.chip.link": "{n} link to add|{n} links to add",
  "plan.chip.unlink": "{n} link to remove|{n} links to remove",
  "plan.chip.remove": "{n} value to remove|{n} values to remove",
  "plan.chip.none": "Nothing is removed",
  "plan.run": "Run plan",
  "plan.reject": "Reject",
  "plan.rejected": "Plan rejected — nothing was changed.",
  "plan.stop": "Cancel the rest",
  "plan.keepOpen": "Don't close the tab while the plan runs.",
  "plan.confirm": "This changes {n} work items. Continue?",
  "plan.confirmRun": "Run",
  "plan.confirmCancel": "Cancel",
  // The footer's consequence, true to plan-runner: in order; a failed step skips what builds on it.
  "plan.order.free": "Steps run in order. A failed step doesn't stop the others.",
  "plan.order.deps": "Steps run in order. If a step fails, the steps that build on it are skipped; the rest still run.",
  "plan.order.first": "{what} first. If that fails, {rest}.",
  "plan.first.iteration": "The sprint is created",
  "plan.first.area": "The area is created",
  "plan.first.create": "The {type} is created",
  "plan.rest.move": "nothing is moved",
  "plan.rest.any": "nothing else is done",
  "plan.progress": "{done} of {total} done",
  "plan.summary": "{done} done · {failed} failed · {skipped} skipped",
  // The outcome as the header afterwards.
  "plan.done.iteration": "Sprint {name} created",
  "plan.done.area": "Area {name} created",
  "plan.done.create": "{n} work item created|{n} work items created",
  "plan.done.move": "{done} of {n} work items moved",
  "plan.done.bulk": "{done} of {n} work items changed",
  "plan.done.other": "{n} change made|{n} changes made",
  "plan.done.none": "Nothing was changed",
  "plan.board": "View on the sprint board",
  "plan.retry": "Retry failed steps",
  "plan.runRemaining": "Run remaining",
  "plan.reloadedNote": "The page reloaded during the run. This is what ran:",
  "plan.include": "Include in plan",
  "plan.pickStep": "Include in plan: step {n}, {desc}",
  "plan.dependsOn": "Depends on step {n}, which isn't included.",
  "plan.similar": "Similar to #{id} {title}",
  "plan.unusual": "Unusual hierarchy: {type} under {parent}",
  "plan.titleField": "Title",
  "plan.pickRow": "#{id} {title}",
  // Step headings.
  "plan.head.iteration": "Create sprint",
  "plan.head.area": "Create area",
  "plan.head.create": "Create {type}",
  "plan.head.field": "Change field",
  "plan.head.move": "Move {n} work item|Move {n} work items",
  "plan.head.bulk": "Change fields on {n} work item|Change fields on {n} work items",
  "plan.head.link": "Link",
  "plan.head.unlink": "Remove link",
  // References "(n)" are never shown raw.
  "plan.ref": "{what} (created in step {n})",
  "plan.ref.iteration": "Sprint {name}",
  "plan.ref.area": "Area {name}",
  "plan.ref.create": "#(new) {title}",
  "plan.under": "Under {ref}",
  "plan.inSprint": "Sprint: {ref}",
  "plan.inArea": "Area: {ref}",
  "plan.name": "Name",
  "plan.period": "Dates",
  "plan.place": "Location",
  "plan.addToTeam": "Added to team {team} so it shows on the board.",
  "plan.fromBacklog": "Backlog · {path}",
  "plan.fromPicked": "Selected work items",
  "plan.backlogNote": "Only items directly on the backlog that aren't done, with their tasks (including tasks in a sprint). Test cases aren't included.",
  "plan.their": "{parents} and their {children}",
  "plan.desc.field": "{field} on {target}: \"{value}\"",
  "plan.desc.tagAdd": "Add tag \"{value}\" to {target}",
  "plan.desc.tagRemove": "Remove tag \"{value}\" from {target}",
  "plan.desc.link": "{source} → {target} ({type})",
  "plan.linkType.child": "child",
  "plan.linkType.parent": "parent",
  "plan.linkType.related": "related",
  "plan.status.pending": "waiting",
  "plan.status.running": "running…",
  "plan.status.done": "✓ done",
  "plan.status.failed": "✕ {error}",
  "plan.status.skipped": "skipped — depends on a step that failed",
  "plan.status.maybe-created": "may have been created — check in Azure DevOps before you try again",
  "plan.status.not-run": "not run",
  "plan.status.reloaded": "not run (the page reloaded)",
  "plan.created": "Created: ",
  "plan.unsupported": "This action isn't supported here.",
  // The trace turns (recognized by the engine's history-window.ts; trace-templates.test.ts).
  "chat.tracePlan": "The plan ran: {done} done, {failed} failed, {skipped} skipped.{created}",
  "chat.tracePlanInterrupted":
    "The plan was interrupted when the page reloaded: {done} done, {failed} failed, {skipped} skipped.{created}",
  "chat.tracePlanCreated": " Created {ids}.",
} as const;

export type PlanStringKey = keyof typeof enPlan;

export function t(key: PlanStringKey | ChatStringKey): string {
  return Object.hasOwn(enPlan, key) ? (tr("plan", key) ?? enPlan[key as PlanStringKey]) : chatT(key as ChatStringKey);
}
