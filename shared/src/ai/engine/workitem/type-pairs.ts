import type { TypePair } from "@boardmate/shared";

export interface BacklogLevel {
  name: string;
  workItemTypes: string[];
  /** The level is hidden in the project's backlog configuration (ADO's hiddenBacklogs or isHidden). */
  hidden?: boolean;
  /** ADO's rank: higher = higher level (Epics 4, Features 3, requirements 2, tasks 1). */
  rank?: number;
}

export interface BacklogConfiguration {
  portfolioBacklogs: BacklogLevel[];
  requirementBacklog: BacklogLevel;
  taskBacklog: BacklogLevel;
}

export interface WorkItemTypeCategory {
  referenceName: string;
  workItemTypes: string[];
}

const TEST_CASE_CATEGORY = "Microsoft.TestCaseCategory";

/**
 * The portfolio levels top-down. ADO gives them in ascending rank (lowest first, e.g. [Features, Epics]; seen live
 * against Services 2026-10-21), while the documentation's examples show descending order. So they are sorted by `rank`,
 * highest first, when all levels have one; otherwise the response order applies.
 */
function topDown(levels: readonly BacklogLevel[]): BacklogLevel[] {
  if (!levels.every((l) => typeof l.rank === "number")) return [...levels];
  return [...levels].sort((a, b) => b.rank! - a.rank!);
}

/**
 * Derives generic parent/child and tests pairs from the project's own
 * backlog configuration — no hard-coded type names (§3.4).
 */
export function deriveTypePairs(
  config: BacklogConfiguration,
  categories: WorkItemTypeCategory[],
): TypePair[] {
  const portfolio = topDown(config.portfolioBacklogs);
  const levels = [...portfolio, config.requirementBacklog, config.taskBacklog];
  const pairs: TypePair[] = [];

  for (let i = 0; i < levels.length - 1; i++) {
    const parentLevel = levels[i];
    const childLevel = levels[i + 1];
    // Skip pairs that involve a hidden level — and don't pair the levels on
    // either side of it (that would be a hierarchy step that doesn't exist).
    if (parentLevel.hidden || childLevel.hidden) continue;
    for (const parentType of parentLevel.workItemTypes) {
      for (const childType of childLevel.workItemTypes) {
        pairs.push({ parentType, childType, relation: "parent-child" });
      }
    }
  }

  const testCaseCategory = categories.find((c) => c.referenceName === TEST_CASE_CATEGORY);
  if (testCaseCategory) {
    const lastPortfolio = portfolio.at(-1);
    const testSourceTypes = [
      ...(config.requirementBacklog.hidden ? [] : config.requirementBacklog.workItemTypes),
      ...(lastPortfolio && !lastPortfolio.hidden ? lastPortfolio.workItemTypes : []),
    ];
    for (const parentType of testSourceTypes) {
      for (const childType of testCaseCategory.workItemTypes) {
        pairs.push({ parentType, childType, relation: "tests" });
      }
    }
  }

  return pairs;
}

/**
 * Is parent → child a type pair the project's backlog hierarchy doesn't have (e.g.
 * Task under Test Case)? Only when both types appear in the pairs: a type that doesn't
 * show up there (custom type, hidden level, bugs outside the backlog) or no pairs at all
 * means the hierarchy is unknown for the type — then no warning. Case-insensitive.
 */
export function isUnusualHierarchy(pairs: readonly TypePair[], parentType: string, childType: string): boolean {
  const parent = parentType.toLowerCase();
  const child = childType.toLowerCase();
  const known = new Set(pairs.flatMap((p) => [p.parentType.toLowerCase(), p.childType.toLowerCase()]));
  if (!known.has(parent) || !known.has(child)) return false;
  return !pairs.some((p) => p.parentType.toLowerCase() === parent && p.childType.toLowerCase() === child);
}
