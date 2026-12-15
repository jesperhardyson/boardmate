import type { CheckResult, InsightsReport } from "@boardmate/shared/src/insights";

// The latest Insights report per work item, in sessionStorage (dies with the tab, like the chat).
// A report only applies to the same revision AND the same set of checks: the rule response's checks (the ones that apply to
// the work item's type, #98) are saved with the report. If they change (a new version, changed process or setting) the
// report is stale and removed, even if the revision is the same.

/** Bumped when the report's shape or what applies changes: older entries are never used (v2: the set of checks). */
export const INSIGHTS_CACHE_VERSION = 2;
const PREFIX = `boardmate.insights.v${INSIGHTS_CACHE_VERSION}`;
const key = (projectId: string, id: number) => `${PREFIX}.${projectId}.${id}`;

/** The rule response the report is judged against (GET /ai/insights/rules). */
type Rules = { rev: number; results: readonly CheckResult[] };

/** The set of checks compared: the rule response's check IDs, sorted and unique. */
export const checkSet = (results: readonly CheckResult[]) => [...new Set(results.map((r) => r.check))].sort();

interface Entry {
  v: number;
  checks: string[];
  report: InsightsReport;
  /** When the analysis was made (ISO); missing in entries saved before it existed. */
  analyzedAt?: string;
}

function isReport(x: unknown): x is InsightsReport {
  const o = x as Partial<InsightsReport> | null;
  return !!o && typeof o.rev === "number" && Array.isArray(o.results) && Array.isArray(o.decisions) && Array.isArray(o.questions);
}

function isEntry(x: unknown): x is Entry {
  const o = x as Partial<Entry> | null;
  return !!o && o.v === INSIGHTS_CACHE_VERSION && Array.isArray(o.checks) && o.checks.every((c) => typeof c === "string") && isReport(o.report);
}

/** The report for the work item's current revision and set of checks, otherwise null (a stale entry is removed). */
export function loadReport(projectId: string, id: number, rules: Rules): InsightsReport | null {
  try {
    const k = key(projectId, id);
    const raw = sessionStorage.getItem(k);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const current = checkSet(rules.results);
    if (isEntry(parsed) && parsed.report.rev === rules.rev && parsed.checks.join() === current.join()) return parsed.report;
    // Different set of checks, version or shape: never used again. (An older revision may stay until it's
    // overwritten; it isn't used anyway.)
    if (!isEntry(parsed) || parsed.checks.join() !== current.join()) sessionStorage.removeItem(k);
    return null;
  } catch {
    return null;
  }
}

/** When the session's report for the work item was made (ISO), if it says. Read after loadReport found it. */
export function cachedAnalyzedAt(projectId: string, id: number): string | undefined {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(key(projectId, id)) ?? "null");
    const at = isEntry(parsed) ? parsed.analyzedAt : undefined;
    return typeof at === "string" ? at : undefined;
  } catch {
    return undefined;
  }
}

/** At most this many reports are saved; the oldest saved is removed first. */
export const MAX_CACHED_REPORTS = 30;
// The keys in save order (oldest first), so the cleanup doesn't need to go through the whole storage.
const INDEX_KEY = `${PREFIX}.index`;

function readIndex(): string[] {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(INDEX_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return []; // broken index: start over (old entries die with the tab)
  }
}

/** Saves the report with the rule response's set of checks (the same response the analysis was made against). */
export function saveReport(projectId: string, id: number, report: InsightsReport, rules: Pick<Rules, "results">, analyzedAt?: string): void {
  try {
    const k = key(projectId, id);
    const index = [...readIndex().filter((x) => x !== k), k];
    while (index.length > MAX_CACHED_REPORTS) sessionStorage.removeItem(index.shift()!);
    const entry: Entry = { v: INSIGHTS_CACHE_VERSION, checks: checkSet(rules.results), report, ...(analyzedAt ? { analyzedAt } : {}) };
    sessionStorage.setItem(k, JSON.stringify(entry));
    sessionStorage.setItem(INDEX_KEY, JSON.stringify(index));
  } catch {
    // Full or blocked storage: the report still shows, just not cached.
  }
}
