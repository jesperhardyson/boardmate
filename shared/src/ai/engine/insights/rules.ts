import { INSIGHTS_CHECKS, type CheckResult, type InsightsCheckId } from "@boardmate/shared/src/insights";
import { applicableChecks } from "./applicability";

// The rule checks (Insights): no AI and no network. The fields are already
// looked up via the field mapping and converted to text by the reader (item-reader.ts).

export interface InsightsItem {
  id: number;
  rev: number;
  title: string;
  type: string;
  /** The type's category (e.g. Microsoft.TaskCategory) from type discovery; null = unknown. Never the type name. */
  category: string | null;
  assignedTo: string;
  iterationPath: string;
  /** The state's category (Proposed, InProgress, Resolved, Completed, Removed) — never the name. */
  stateCategory: string;
  /** Text in the role's field; null = the type lacks the role (the field's checks do not apply, applicability.ts). */
  description: string | null;
  /** The description text comes from the repro steps role (bug-like type). */
  descriptionIsRepro: boolean;
  acceptance: string | null;
  relations: { rel: string; id: number }[];
}

const PARENT = "System.LinkTypes.Hierarchy-Reverse";
const TESTED_BY = "Microsoft.VSTS.Common.TestedBy-Forward";
const DEPENDENCY = /^System\.LinkTypes\.Dependency/;
const DONE_CATEGORIES = new Set(["Resolved", "Completed"]);
const MAX_CRITERIA = 8;
/** Phrases that point to a dependency. */
const DEPENDS = /(?<![\p{L}\p{N}])(depends on|blocked by|waiting for)(?![\p{L}\p{N}])/iu;

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Lines in the acceptance criteria that contain something (bullets, numbering or plain lines). */
function criteriaCount(text: string): number {
  return text.split(/\n+/).filter((line) => norm(line) !== "").length;
}

type Rule = (item: InsightsItem) => Omit<CheckResult, "check">;

const RULES: Partial<Record<InsightsCheckId, Rule>> = {
  // description, acceptance and too-large only run when the type has the field (applicableChecks).
  description: (item) => {
    const text = norm(item.description ?? "");
    if (text === "" && item.descriptionIsRepro) {
      return { status: "gap", key: "description.repro", title: "Repro steps missing", detail: "Describe how the bug happens and what was expected to happen." };
    }
    if (text === "") return { status: "gap", key: "description.missing", title: "Description missing", detail: "Describe what should be done and why." };
    if (text === norm(item.title)) {
      return { status: "gap", key: "description.repeats", title: "Description only repeats the title", detail: "Add what should be done and why." };
    }
    return { status: "ok", key: "description.ok", title: "Description present" };
  },
  acceptance: (item) => {
    if (norm(item.acceptance ?? "") === "") {
      return { status: "gap", key: "acceptance.missing", title: "Acceptance criteria missing", detail: "Without criteria there is no way to tell when the work item is done." };
    }
    return { status: "ok", key: "acceptance.ok", title: "Acceptance criteria present" };
  },
  parent: (item) =>
    item.relations.some((r) => r.rel === PARENT)
      ? { status: "ok", key: "parent.ok", title: "Linked to a parent" }
      : { status: "gap", key: "parent.gap", title: "Not linked to a parent" },
  "sprint-assigned": (item) => {
    if (!item.iterationPath.includes("\\")) return { status: "unknown", key: "sprint.none", title: "Not in a sprint" };
    return item.assignedTo.trim()
      ? { status: "ok", key: "sprint.ok", title: "Assigned in the sprint" }
      : { status: "gap", key: "sprint.unassigned", title: "In the sprint but not assigned", detail: "No one owns the work item in the sprint." };
  },
  "unlinked-dependencies": (item) => {
    // Inline code does not count (`#12` is text, not a work item).
    const text = [item.title, item.description ?? "", item.acceptance ?? ""].join("\n").replace(/`[^`]*`/g, " ");
    const linked = new Set(item.relations.map((r) => r.id));
    const mentioned = [...new Set([...text.matchAll(/(?:^|[^\w&/])#(\d{1,9})\b/g)].map((m) => Number(m[1])))];
    const unlinked = mentioned.filter((id) => id !== item.id && !linked.has(id));
    if (unlinked.length > 0) {
      const ids = unlinked.map((id) => `#${id}`).join(", ");
      return {
        status: "gap",
        key: "deps.ids",
        values: { ids },
        title: "Mentions work items without a link",
        detail: `Link ${ids} so the dependency shows on the board.`,
      };
    }
    if (DEPENDS.test(text) && !item.relations.some((r) => DEPENDENCY.test(r.rel))) {
      return { status: "gap", key: "deps.text", title: "Mentions a dependency without a link", detail: "The text says the work item is waiting for something, but there is no dependency link." };
    }
    return { status: "ok", key: "deps.ok", title: "No unlinked dependencies" };
  },
  "test-cases": (item) => {
    if (!DONE_CATEGORIES.has(item.stateCategory)) return { status: "unknown", key: "tests.unresolved", title: "The work item is not resolved yet" };
    return item.relations.some((r) => r.rel === TESTED_BY)
      ? { status: "ok", key: "tests.ok", title: "Test cases linked" }
      : { status: "gap", key: "tests.gap", title: "No test cases linked", detail: "The work item is resolved but no test case is linked (Tested By)." };
  },
  "too-large": (item) => {
    const n = criteriaCount(item.acceptance ?? "");
    return n > MAX_CRITERIA
      ? { status: "gap", key: "size.large", values: { n: String(n) }, title: `Large work item: ${n} acceptance criteria`, detail: "Consider breaking it down into smaller work items." }
      : { status: "ok", key: "size.ok", title: "Reasonable size" };
  },
};

/** The checks whose "Write suggestion" runs the field's template; they only apply to types that have the field. */
const WRITES: Partial<Record<InsightsCheckId, NonNullable<CheckResult["role"]>>> = {
  description: "description",
  acceptance: "acceptance",
};

/**
 * The enabled rule checks that apply to the work item, in catalog order (AI checks are skipped).
 * A check for a field the type lacks is left out; a field check carries the field's role.
 */
export function runRuleChecks(item: InsightsItem, checks: readonly InsightsCheckId[]): CheckResult[] {
  const on = new Set(applicableChecks(item, checks));
  return INSIGHTS_CHECKS.filter((c) => c.kind === "rule" && on.has(c.id)).map((c) => {
    const role = WRITES[c.id];
    return { check: c.id, ...RULES[c.id]!(item), ...(role ? { role } : {}) };
  });
}
