// Strings for the reach and insight cards and writers (comments, artifact links, test suites, wiki pages, charts). Separate file so they ship with
// the hub's lazy reach chunk and never with the initial script. `t` also takes the chat's lazy keys.
import { tr } from "./en";
import { t as chatT, type ChatStringKey } from "./en-chat-lazy";

export { fill } from "./en";

export const enReach = {
  "reach.commentTitle": "Comment on",
  "reach.commentLabel": "Comment",
  "reach.unlinkTitle": "Remove the link from",
  "reach.casesTitle": "Add {n} test case(s) to the suite {suite}",
  "reach.suiteTitle": "New test suite in {plan}",
  "reach.suiteParent": "Under",
  "reach.suiteName": "Name",
  "reach.inPlan": "Plan: {plan}",
  "reach.mentionNote": "Mentioned people are notified by Azure DevOps.",
  "reach.traceCommented": "Commented on #{id}.",
  "reach.traceMaybeCommented": "The comment on #{id} may have gone through — check in Azure DevOps before you try again.",
  "reach.traceLinked": "Linked #{id} to {label}.",
  "reach.traceUnlinked": "Removed the link from #{id} to {label}.",
  "reach.traceCasesAdded": "Added {n} test case(s) to the suite {suite}.",
  "reach.traceSuiteCreated": "Created the test suite {name} under {parent}.",
  "reach.maybeCommented": "The comment may have been added — check the work item before you try again.",
  "reach.maybeCreated": "The suite may have been created — check the test plan before you try again.",
  "reach.alreadyLinked": "The work item is already linked to it.",
  "reach.wrongProject": "The suggestion points to another project — nothing was written.",
  "reach.invalid": "The suggestion is invalid — nothing was written.",
  "reach.forbidden": "You don't have permission to do this in the project.",
  "reach.notFound": "It no longer exists in Azure DevOps (or is in another project).",
  "reach.busy": "Azure DevOps was busy with another change to the test plan — nothing was written. Try again.",
  "reach.failed": "Azure DevOps rejected the change ({status}).",
  "reach.wikiCreate": "New wiki page",
  "reach.wikiUpdate": "Update the wiki page",
  "reach.wikiAppend": "Add to the wiki page",
  "reach.wikiIn": "in {wiki}",
  "reach.wikiChanged": "The page changed — run again. Nothing was written.",
  "reach.wikiExists": "A page already exists at that path — nothing was written.",
  "reach.wikiNoParent": "The parent page {path} doesn't exist in this wiki — nothing was written.",
  "reach.maybeWiki": "The page may have been saved — check the wiki before you try again.",
  "reach.traceWiki": "Saved the wiki page {path}.",
  "reach.traceMaybeWiki": "The wiki page {path} may have been saved — check the wiki before you try again.",
  "reach.diffOmitted": "…",
  "reach.unlinkedAt": "Some @names aren't linked to a person and won't notify anyone.",
  "reach.chartTable": "Show as a table",
} as const;

export type ReachStringKey = keyof typeof enReach;

export function t(key: ReachStringKey | ChatStringKey): string {
  return Object.hasOwn(enReach, key) ? (tr("reach", key) ?? enReach[key as ReachStringKey]) : chatT(key as ChatStringKey);
}
