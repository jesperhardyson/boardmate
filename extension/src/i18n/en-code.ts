// Code card strings (phase 4). Separate file so they ship with the lazy chunk and not
// the hub's initial script.
import { tr } from "./en";
export { fill } from "./en";

export const enCode = {
  "code.open": "Open in Azure DevOps",
  "code.prs": "{heading} · {n}",
  "code.wiOne": "{n} work item",
  "code.wiAll": "{n} work items",
  "code.wiMany": "{n}+ work items",
  "code.wiShowing": "Showing {n} of {total}",
  "code.wiShowAll": "Show all {n}",
  "code.hits": "Code results · {n} of {total}",
  "code.allHits": "Show all results in Azure DevOps",
  "code.lines": "lines {from}–{to} of {total}",
  "code.truncated": "The excerpt is shortened.",
  "code.diffTruncated": "The change is shortened — open in Azure DevOps to see all of it.",
  "code.hit": "Match on line {n}",
  "code.reviewers": "Reviewers",
  "code.required": "(required)",
  "code.workItems": "Linked work items",
  "code.noWorkItems": "None",
  "code.threads": "Comment threads",
  "code.threadCount": "{open} active · {resolved} resolved",
  "code.files": "Changed files · {n}",
  "code.moreFiles": "Show all {n} files",
  "code.renamedFrom": "renamed from {path}",
  "code.change.add": "added",
  "code.change.edit": "edited",
  "code.change.delete": "deleted",
  "code.pill.waiting-on-you": "Waiting for you",
  "code.pill.waiting-on-team": "Waiting for your team",
  "code.pill.approved-by-you": "Approved by you",
  "code.pill.waiting-on-author": "Waiting for author",
  "code.pill.rejected-by-you": "Rejected by you",
  "code.state.active": "Active",
  "code.state.draft": "Draft",
  "code.state.completed": "Completed",
  "code.state.abandoned": "Abandoned",
  "code.vote.10": "✓ Approved",
  "code.vote.5": "✓ Approved with suggestions",
  "code.vote.0": "No vote",
  "code.vote.-5": "Waiting for author",
  "code.vote.-10": "✗ Rejected",
  "code.today": "today",
  "code.yesterday": "yesterday",
  "code.daysAgo": "{n} days ago",
} as const;

export type CodeStringKey = keyof typeof enCode;

export function t(key: CodeStringKey): string {
  return tr("code", key) ?? enCode[key];
}
