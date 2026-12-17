// Insights strings (the settings tab, the field panel's menu row and the side panel).
import { tr } from "./en";
import type { InsightsCheckId } from "@boardmate/shared/src/insights";

export { fill } from "./en";

/** The checks' names in settings and the dialog. */
export const CHECK_LABELS: Readonly<Record<InsightsCheckId, string>> = {
  description: "Has a description that's more than the title repeated",
  acceptance: "Has acceptance criteria (for types that have the field)",
  parent: "Linked to a parent",
  "sprint-assigned": "In a sprint but not assigned",
  "unlinked-dependencies": "Mentions #id or \"waiting for\" without a link to the work item",
  "test-cases": "Test cases linked (Tested By) before the work item is resolved",
  "too-large": "Too big: more than 8 acceptance criteria → suggest Break down (for types that have the field)",
  "who-what-why": "The description does its job: requirement who, what and why; task what and when done; bug repro steps",
  "testable-criteria": "The acceptance criteria are testable (for types that have the field)",
  "error-cases": "The criteria cover error and edge cases (for types that have the field)",
  "vague-words": "Vague words without measures",
  contradictions: "Contradictions between description, criteria and comments",
  questions: "Unanswered questions in the comments",
  decisions: "Decisions in the comments that aren't in the description",
  gdpr: "Personal data mentioned without handling (GDPR)",
  accessibility: "Accessibility for user interfaces",
  security: "Security and permissions when data changes",
  "project-rules": "The work item follows the project context rules",
};

/** A check's label in the page's language. */
export const checkLabel = (id: InsightsCheckId): string => tr("insights", `CHECK_LABELS.${id}`) ?? CHECK_LABELS[id];

export const enInsights = {
  "insights.tab": "Insights",
  "insights.heading": "Insights",
  "insights.enabled": "Insights is on for this project",
  "insights.enabledHint": "Off: the row disappears from the More actions menu and no analysis runs.",
  "insights.checksHeading": "Spec health checks",
  "insights.checksIntro":
    "Rule checks run as soon as the work item opens (no AI, no cost) and give the score in the menu. AI checks run when someone clicks Analyze.",
  "insights.ruleGroup": "Rule checks · instant",
  "insights.aiGroup": "AI checks · on Analyze",
  "insights.typesHeading": "Applies to types",
  "insights.typesIntro": "Insights only shows on the selected types.",
  "insights.typesFailed": "Couldn't read the project's types — Insights applies to all types.",
  "insights.loading": "Loading…",
  "insights.menuAnalyze": "Analyze work item",
  "insights.menuBusy": "Analyzing…",
  "insights.menuIssues": "{n} things to fix",
  "insights.menuIssue": "1 thing to fix",
  "insights.menuMore": "analyze for more",
  "insights.menuScore": "spec health {score}",
  "insights.menuClean": "Spec health {score} · nothing to fix",
} as const;

export type InsightsStringKey = keyof typeof enInsights;

export function t(key: InsightsStringKey): string {
  return tr("insights", key) ?? enInsights[key];
}
