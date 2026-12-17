// The Boardmate sidebar's strings (entry insights: Chat, Insights and Break down).
// Separate file: an object's keys aren't tree-shaken, and the field panel's startup script (which reads
// en-insights for the menu row) shouldn't carry the panel's text.
import type { CheckResult } from "@boardmate/shared/src/insights";
import { fill, tr } from "./en";
export { fill } from "./en";

export const enInsightsPanel = {
  "insights.badConfig": "Couldn't open Boardmate: the work item is missing. Close the panel and open it again.",
  "insights.tabInsights": "Insights",
  "insights.tabChat": "Chat",
  "insights.health": "Spec health",
  "insights.outOf": "/ 100",
  "insights.preliminary": "preliminary — rule checks only",
  "insights.analyzing": "Analyzing the work item …",
  "insights.skeletonNote": "Rule checks show right away. The AI part fills in when the analysis is done.",
  "insights.decisions": "Decisions",
  "insights.questions": "Open questions",
  "insights.own": "Custom checks",
  "insights.reviewing": "Reviewing…",
  // The marker's meaning for screen readers (the symbol and color are aria-hidden/visual).
  "insights.mark.ok": "ok",
  "insights.mark.missing": "missing",
  "insights.mark.unclear": "unclear",
  "insights.mark.gap": "to fix",
  "insights.reviewFailed": "The review couldn't run: {error}",
  "insights.write": "Write suggestion",
  "insights.help": "Help me",
  "insights.helpLabel": "Help me with {title}",
  "insights.helpAsk": "Help me fix \"{title}\" in #{id}",
  "insights.ask": "Ask the assistant",
  "insights.askQuestion": "Help me answer the open question in #{id}: \"{text}\"",
  "insights.aiNote": "AI analysis — check before you act. Nothing changes until you approve it.",
  "insights.again": "Analyze again",
  "insights.analyzedAt": "Analyzed {when}",
  "insights.inputLabel": "Ask about this work item",
  "insights.inputPlaceholderItem": "Ask about #{id}…",
  "insights.send": "Send",
  // The chat tab (lazy part).
  "insights.chatLoading": "Loading chat …",
  "insights.chatFailed": "Couldn't load the chat. Close the panel and open it again.",
  "insights.chatGreeting": "What do you want to do with \"{title}\"?",
  "insights.starterReady": "What's missing for it to be ready?",
  "insights.starterReadyText": "What's missing for #{id} to be ready?",
  "insights.starterBreakdown": "Break down into tasks",
  "insights.starterBreakdownText": "Break down #{id} into tasks",
  "insights.starterTests": "Write test cases",
  "insights.starterTestsText": "Write test cases for #{id}",
  "insights.starterSteps": "Test steps",
  "insights.starterWeek": "What happened in the last week?",
  "insights.starterWeekText": "What happened with #{id} in the last week?",
  "insights.starterChildren": "Which children aren't done?",
  "insights.starterChildrenText": "Which children of #{id} aren't done?",
  "insights.dismiss": "Dismiss message",
  "insights.stale": "The work item has changed – analyze again",
  "insights.formRefreshed": "The work item changed, and the form is updated.",
  "insights.formReload":
    "The work item changed in Azure DevOps. Reload the work item to see the change in the form. If you have unsaved changes there, copy them first (saving them would now conflict with the change).",
  // The sidebar (M1–M3): header, tabs, several work items, the project rule and Break down.
  "sidebar.tabs": "Boardmate",
  "sidebar.feedback": "Send feedback",
  "sidebar.tabBreakdown": "Break down",
  "sidebar.openItem": "Open #{id} in a new tab",
  "sidebar.under": "under #{id} {title}",
  "sidebar.and": "and",
  "sidebar.many": "{n} work items",
  "sidebar.selected": "selected",
  "sidebar.selectedBacklog": "selected in the backlog",
  "sidebar.selectedQuery": "selected in the query results",
  "sidebar.capped": "Boardmate uses the first {n} of the {total} selected work items.",
  "sidebar.oneInsights": "Insights works on one work item at a time",
  "sidebar.oneBreakdown": "Break down works on one work item at a time",
  "sidebar.pickOne": "The chat knows all {n} work items. Insights and Break down work on one at a time — pick one:",
  "sidebar.pickLabel": "Open #{id} {title} on its own",
  "sidebar.contextOnly": "Context: #{id}",
  "sidebar.context": "Context: #{id} and {children}",
  "sidebar.contextParent": "Context: #{id}, its parent #{parent} and {children}",
  "sidebar.child": "{n} child",
  "sidebar.children": "{n} children",
  "sidebar.placeholderMany": "Ask about these {n} work items…",
  "sidebar.greetingMany": "What do you want to know about these {n} work items?",
  "sidebar.starterCompare": "Compare these {n} items",
  "sidebar.starterCompareText": "Compare {ids}",
  "sidebar.starterCommon": "What do they have in common?",
  "sidebar.starterCommonText": "What do {ids} have in common?",
  "sidebar.starterRisk": "Which one is the riskiest?",
  "sidebar.starterRiskText": "Which of {ids} is the riskiest?",
  "sidebar.starterOrder": "Suggest an order to work on them",
  "sidebar.starterOrderText": "Suggest an order to work on {ids}",
  "sidebar.otherProject": "#{id} is in another project. Boardmate works on work items in the current project — open it from its own project.",
  "sidebar.otherProjects":
    "{ids} are in another project. Boardmate works on work items in the current project — select only this project's work items.",
  "sidebar.readFailed": "Couldn't read the work item from Azure DevOps. Close the panel and try again.",
  "sidebar.tabLoading": "Loading …",
  "sidebar.tabFailed": "Couldn't load the tab. Close the panel and open it again.",
  "sidebar.refreshBoard": "Refresh the board to see the new work items.",
  "sidebar.reloadItem": "Reload the work item to see the new child work items.",
  "sidebar.boardReload": "The work item changed in Azure DevOps. Refresh the board to see the change.",
  // The rule checks' results by key (CheckResult.key; shared/src/ai/engine/insights/rules.ts has the same English).
  "rule.description.repro": "Repro steps missing",
  "rule.description.repro.detail": "Describe how the bug happens and what was expected to happen.",
  "rule.description.missing": "Description missing",
  "rule.description.missing.detail": "Describe what should be done and why.",
  "rule.description.repeats": "Description only repeats the title",
  "rule.description.repeats.detail": "Add what should be done and why.",
  "rule.description.ok": "Description present",
  "rule.acceptance.missing": "Acceptance criteria missing",
  "rule.acceptance.missing.detail": "Without criteria there is no way to tell when the work item is done.",
  "rule.acceptance.ok": "Acceptance criteria present",
  "rule.parent.ok": "Linked to a parent",
  "rule.parent.gap": "Not linked to a parent",
  "rule.sprint.none": "Not in a sprint",
  "rule.sprint.ok": "Assigned in the sprint",
  "rule.sprint.unassigned": "In the sprint but not assigned",
  "rule.sprint.unassigned.detail": "No one owns the work item in the sprint.",
  "rule.deps.ids": "Mentions work items without a link",
  "rule.deps.ids.detail": "Link {ids} so the dependency shows on the board.",
  "rule.deps.text": "Mentions a dependency without a link",
  "rule.deps.text.detail": "The text says the work item is waiting for something, but there is no dependency link.",
  "rule.deps.ok": "No unlinked dependencies",
  "rule.tests.unresolved": "The work item is not resolved yet",
  "rule.tests.ok": "Test cases linked",
  "rule.tests.gap": "No test cases linked",
  "rule.tests.gap.detail": "The work item is resolved but no test case is linked (Tested By).",
  "rule.size.large": "Large work item: {n} acceptance criteria",
  "rule.size.large.detail": "Consider breaking it down into smaller work items.",
  "rule.size.ok": "Reasonable size",
} as const;

export type InsightsPanelStringKey = keyof typeof enInsightsPanel;

export function t(key: InsightsPanelStringKey): string {
  return tr("insights-panel", key) ?? enInsightsPanel[key];
}

/** A check in the page's language: a rule check's title and detail by its key, the model's check as it is. */
export function inPageLanguage(r: CheckResult): CheckResult {
  if (!r.key) return r;
  const text = (key: string, en: string | undefined) => {
    const translated = tr("insights-panel", key);
    return translated === undefined ? en : fill(translated, r.values ?? {});
  };
  const detail = text(`rule.${r.key}.detail`, r.detail);
  return { ...r, title: text(`rule.${r.key}`, r.title)!, ...(detail === undefined ? {} : { detail }) };
}
