// Insights on a work item (M4): check catalog, types and score.
// The score is always computed here, never by the model.

export type CheckKind = "rule" | "ai";

/** The catalog in a fixed order: id, kind and whether the check is on by default. */
export const INSIGHTS_CHECKS = [
  { id: "description", kind: "rule", defaultOn: true },
  { id: "acceptance", kind: "rule", defaultOn: true },
  { id: "parent", kind: "rule", defaultOn: false },
  { id: "sprint-assigned", kind: "rule", defaultOn: true },
  { id: "unlinked-dependencies", kind: "rule", defaultOn: true },
  { id: "test-cases", kind: "rule", defaultOn: false },
  { id: "too-large", kind: "rule", defaultOn: false },
  { id: "who-what-why", kind: "ai", defaultOn: true },
  { id: "testable-criteria", kind: "ai", defaultOn: true },
  { id: "error-cases", kind: "ai", defaultOn: true },
  { id: "vague-words", kind: "ai", defaultOn: true },
  { id: "contradictions", kind: "ai", defaultOn: true },
  { id: "questions", kind: "ai", defaultOn: true },
  { id: "decisions", kind: "ai", defaultOn: true },
  { id: "gdpr", kind: "ai", defaultOn: false },
  { id: "accessibility", kind: "ai", defaultOn: false },
  { id: "security", kind: "ai", defaultOn: false },
  { id: "project-rules", kind: "ai", defaultOn: false },
] as const satisfies readonly { id: string; kind: CheckKind; defaultOn: boolean }[];

export type InsightsCheckId = (typeof INSIGHTS_CHECKS)[number]["id"];

/** Fills the Open questions and Decisions lists; not counted in the score. */
const LIST_CHECKS: ReadonlySet<InsightsCheckId> = new Set(["questions", "decisions"]);

export function isInsightsCheckId(x: unknown): x is InsightsCheckId {
  return typeof x === "string" && INSIGHTS_CHECKS.some((c) => c.id === x);
}

export function checkKind(id: InsightsCheckId): CheckKind {
  return INSIGHTS_CHECKS.find((c) => c.id === id)!.kind;
}

/**
 * A check's outcome. `unknown` = could not be assessed (e.g. outside a sprint) and is not counted. A check
 * that does not apply to the work item's type (the type lacks the field it reviews) is not among the results at all.
 */
export interface CheckResult {
  check: InsightsCheckId;
  status: "ok" | "gap" | "unknown";
  title: string;
  detail?: string;
  /** A rule check's text by key (`rule.<key>` and `rule.<key>.detail` in the extension's string files, with `values` for
   * their {placeholders}), so the page can show it in its language. The model's checks have none: their text follows the
   * work item's language. */
  key?: string;
  values?: Record<string, string>;
  /** The field "Write suggestion" writes to (the field panel's template for the role). Set only when the type has the field. */
  role?: "description" | "acceptance";
}

/**
 * "Help me" on an issue in the Insights panel (ChatRequest.insightsHelp): the chat should help fix
 * exactly that check in the work item. The engine steers the answer with the check's own definition (from the id); the heading and
 * the explanation come from the analysis (the model's text about the work item) and are untrusted data: they are sanitized and put in
 * the conversation note, never in the system prompt.
 */
export interface InsightsHelp {
  check: InsightsCheckId;
  workItemId: number;
  title: string;
  detail?: string;
}

/** Caps for InsightsHelp (same as the analysis's heading and detail). */
export const MAX_INSIGHTS_HELP_TITLE = 120;
export const MAX_INSIGHTS_HELP_DETAIL = 400;

/** Source of a decision or a question: a comment on the work item or a linked work item. */
export interface InsightsSource {
  kind: "comment" | "item";
  id: number;
  label: string;
}

export interface InsightsEntry {
  text: string;
  source: InsightsSource;
}

export interface InsightsReport {
  /** The work item's revision when the report was made (a cached report only applies to the same revision). */
  rev: number;
  score: number | null;
  results: CheckResult[];
  decisions: InsightsEntry[];
  questions: InsightsEntry[];
}

/** The response from GET /ai/insights/rules. */
export interface InsightsRulesResponse {
  rev: number;
  results: CheckResult[];
}

export interface InsightsSettings {
  enabled: boolean;
  checks: InsightsCheckId[];
  /** Work item types Insights is shown for; null = all. */
  types: string[] | null;
}

export const DEFAULT_INSIGHTS_SETTINGS: InsightsSettings = {
  enabled: true,
  checks: INSIGHTS_CHECKS.filter((c) => c.defaultOn).map((c) => c.id),
  types: null,
};

const MAX_TYPES = 200;
const MAX_TYPE_LENGTH = 128;

/** Settings from storage: wrong shape → null; unknown checks and duplicates are dropped. */
export function checkInsightsSettings(x: unknown): InsightsSettings | null {
  if (typeof x !== "object" || x === null) return null;
  const o = x as Record<string, unknown>;
  if (typeof o.enabled !== "boolean" || !Array.isArray(o.checks)) return null;
  const checks = [...new Set(o.checks.filter(isInsightsCheckId))];
  let types: string[] | null = null;
  if (Array.isArray(o.types)) {
    types = [...new Set(o.types.filter((t): t is string => typeof t === "string" && t !== "" && t.length <= MAX_TYPE_LENGTH))].slice(0, MAX_TYPES);
  }
  return { enabled: o.enabled, checks, types };
}

/** The share of passed checks among the assessed ones (0–100); list checks and `unknown` are not counted. */
export function insightsScore(results: readonly CheckResult[]): number | null {
  const judged = results.filter((r) => !LIST_CHECKS.has(r.check) && r.status !== "unknown");
  if (judged.length === 0) return null;
  return Math.round((100 * judged.filter((r) => r.status === "ok").length) / judged.length);
}

export function scoreLabel(score: number): string {
  if (score < 50) return "needs work";
  if (score < 80) return "needs review";
  return "ready";
}

/** Insights is shown for the work item: turned on and the type selected (null = all types). */
export function insightsAppliesTo(settings: InsightsSettings, type: string): boolean {
  return settings.enabled && (settings.types === null || settings.types.includes(type));
}

/** Number of things to fix: issues in checks that count in the score. */
export function insightsIssueCount(results: readonly CheckResult[]): number {
  return results.filter((r) => r.status === "gap" && !LIST_CHECKS.has(r.check)).length;
}
