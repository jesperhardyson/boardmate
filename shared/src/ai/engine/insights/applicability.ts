import type { CheckResult, InsightsCheckId } from "@boardmate/shared/src/insights";
import type { InsightsItem } from "./rules";

// Which checks apply to a work item (Insights). Decided per work item, from
// the field mapping's roles and the type's category — never the type name. A check that reviews a field
// the type lacks does not apply: it is not sent to the model and is not among the results (not `unknown`).

/** The field (role) each field-bound check reviews; null on the work item = the type lacks the role. */
const FIELD_OF: Partial<Record<InsightsCheckId, "description" | "acceptance">> = {
  description: "description",
  "who-what-why": "description",
  acceptance: "acceptance",
  "too-large": "acceptance",
  "testable-criteria": "acceptance",
  "error-cases": "acceptance",
};

/** The enabled checks that apply to the work item, in the same order. */
export function applicableChecks(item: InsightsItem, checks: readonly InsightsCheckId[]): InsightsCheckId[] {
  return checks.filter((c) => {
    const field = FIELD_OF[c];
    return field === undefined || item[field] !== null;
  });
}

/** The AI checks on a field's content and the rule check that finds the field missing. */
const CONTENT_OF: Partial<Record<InsightsCheckId, InsightsCheckId>> = {
  "who-what-why": "description",
  "testable-criteria": "acceptance",
  "error-cases": "acceptance",
};

/**
 * The AI checks still worth asking after the rule checks, in the same order. When a rule check finds the field
 * missing, the AI checks on its content would only repeat it ("Missing acceptance criteria", "No error cases"):
 * they are not sent and are not among the results.
 */
export function aiChecksAfterRules(checks: readonly InsightsCheckId[], rules: readonly CheckResult[]): InsightsCheckId[] {
  const missing = new Set(rules.filter((r) => r.status === "gap").map((r) => r.check));
  return checks.filter((c) => {
    const rule = CONTENT_OF[c];
    return rule === undefined || !missing.has(rule);
  });
}

const REQUIREMENT_LIKE = new Set(["Microsoft.RequirementCategory", "Microsoft.FeatureCategory", "Microsoft.EpicCategory"]);
const TASK = "Microsoft.TaskCategory";
const BUG = "Microsoft.BugCategory";

/**
 * What the description's purpose check (id `who-what-why`, unchanged for the project settings' sake)
 * assesses, by the type's category. The repro steps role counts as a bug even when the type is in the
 * requirement category (bugs as requirements). Unknown or custom category → a general text.
 */
export function purposeText(item: InsightsItem): string {
  if (item.descriptionIsRepro) return "Repro steps and expected versus actual result are present.";
  if (item.category === BUG) return "The description contains repro steps and expected versus actual result.";
  if (item.category === TASK) return "The description states what should be done and when it is done.";
  if (item.category !== null && REQUIREMENT_LIKE.has(item.category)) return "The description states who needs something, what and why.";
  return "The description states what should be done and why.";
}
