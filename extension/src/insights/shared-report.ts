import {
  insightsScore,
  isInsightsCheckId,
  type CheckResult,
  type InsightsEntry,
  type InsightsReport,
  type InsightsRulesResponse,
} from "@boardmate/shared/src/insights";
import type { DataStore } from "../settings/settings-store";
import { checkSet } from "./insights-cache";

// The latest Insights report per work item, shared by everyone in the org (the extension's document storage):
// the same revision and set of checks always shows the same result, and nobody pays for a new analysis
// until the work item changes or someone clicks Analyze again. The session cache (insights-cache) stays in front.
// Any user with the extension can write these documents, so what is read back is untrusted: every field is
// checked, the score is recomputed (never the stored one) and the texts are only ever rendered as text.

/** Bumped when the stored shape changes: older documents are ignored and overwritten on the next analysis. */
const VERSION = 1;
const key = (projectId: string, id: number) => `insights:${projectId}:${id}`;

interface Doc {
  v: number;
  checks: string[];
  analyzedAt: string;
  report: InsightsReport;
}

const STATUSES: ReadonlySet<string> = new Set(["ok", "gap", "unknown"]);
const ROLES: ReadonlySet<string> = new Set(["description", "acceptance"]);
const isStr = (x: unknown): x is string => typeof x === "string";

function toResult(x: unknown): CheckResult | null {
  const o = x as Record<string, unknown> | null;
  if (!o || !isInsightsCheckId(o.check) || !isStr(o.status) || !STATUSES.has(o.status) || !isStr(o.title)) return null;
  return {
    check: o.check,
    status: o.status as CheckResult["status"],
    title: o.title,
    ...(isStr(o.detail) ? { detail: o.detail } : {}),
    ...(isStr(o.role) && ROLES.has(o.role) ? { role: o.role as CheckResult["role"] } : {}),
  };
}

function toEntry(x: unknown): InsightsEntry | null {
  const o = x as { text?: unknown; source?: Record<string, unknown> } | null;
  const s = o?.source;
  if (!o || !isStr(o.text) || !s || (s.kind !== "comment" && s.kind !== "item") || typeof s.id !== "number" || !isStr(s.label)) return null;
  return { text: o.text, source: { kind: s.kind, id: s.id, label: s.label } };
}

const keep = <T,>(xs: unknown, f: (x: unknown) => T | null): T[] => (Array.isArray(xs) ? xs.map(f).filter((x): x is T => x !== null) : []);

/** The shared report for the work item's current revision and set of checks, otherwise null (also on any read error). */
export async function loadSharedReport(
  ds: DataStore,
  projectId: string,
  id: number,
  rules: InsightsRulesResponse,
): Promise<{ report: InsightsReport; analyzedAt: string } | null> {
  try {
    const doc = (await ds.getValue<Partial<Doc>>(key(projectId, id))) ?? null;
    const r = doc?.report as Partial<InsightsReport> | undefined;
    if (doc?.v !== VERSION || !isStr(doc.analyzedAt) || !Array.isArray(doc.checks) || !r || r.rev !== rules.rev) return null;
    if (doc.checks.join() !== checkSet(rules.results).join()) return null;
    const results = keep(r.results, toResult);
    return {
      report: { rev: rules.rev, score: insightsScore(results), results, decisions: keep(r.decisions, toEntry), questions: keep(r.questions, toEntry) },
      analyzedAt: doc.analyzedAt,
    };
  } catch {
    return null;
  }
}

/** Saves the report for everyone; a failed write (a concurrent save, no access) only means the next viewer analyzes again. */
export async function saveSharedReport(
  ds: DataStore,
  projectId: string,
  id: number,
  report: InsightsReport,
  rules: Pick<InsightsRulesResponse, "results">,
  analyzedAt: string,
): Promise<void> {
  try {
    const doc: Doc = { v: VERSION, checks: checkSet(rules.results), analyzedAt, report };
    await ds.setValue(key(projectId, id), doc);
  } catch {
    // Not saved: the report still shows.
  }
}
