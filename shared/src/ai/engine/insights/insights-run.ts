import type { UiLanguage } from "../../../ui-language";
import { checkKind, insightsAppliesTo, insightsScore, type InsightsCheckId, type InsightsReport, type InsightsSettings } from "@boardmate/shared/src/insights";
import type { ChatMessage } from "../../chat-provider";
import { analyzeSources, buildAnalyzeMessages, parseAnalyzeResponse, type AnalyzeInput } from "./analyze-prompt";
import { aiChecksAfterRules, applicableChecks } from "./applicability";
import { runRuleChecks, type InsightsItem } from "./rules";

// Insights (/ai/insights/rules, /ai/insights/analyze) from a target to its report, without sign-in, access, rate
// limits, statistics or the AI call itself; the browser runs this. Read only.

const MAX_PROJECT_ID = 64;

export interface InsightsTarget {
  projectId: string;
  workItemId: number;
}

/** The project and the work item, or null (invalid: "projectId or workItemId is missing or invalid", 400). */
export function checkInsightsTarget(projectId: unknown, workItemId: unknown): InsightsTarget | null {
  if (typeof projectId !== "string" || !projectId || projectId.length > MAX_PROJECT_ID) return null;
  if (typeof workItemId !== "number" || !Number.isSafeInteger(workItemId) || workItemId <= 0) return null;
  return { projectId, workItemId };
}

/** What Insights reads, bound to the user and the project. */
export interface InsightsReads {
  settings: () => Promise<InsightsSettings>;
  /** The work item in the project; null = not in the project. */
  item: (workItemId: number) => Promise<InsightsItem | null>;
}

export interface InsightsRefusal {
  ok: false;
  status: 403 | 404;
  error: string;
}

/** Insights turned on, the work item in the project and its type selected. The project's own on/off is the caller's. */
export async function prepareInsights(
  t: InsightsTarget,
  reads: InsightsReads,
): Promise<{ ok: true; item: InsightsItem; settings: InsightsSettings } | InsightsRefusal> {
  const settings = await reads.settings();
  if (!settings.enabled) return { ok: false, status: 403, error: "Insights is turned off for this project" };
  const item = await reads.item(t.workItemId);
  if (!item) return { ok: false, status: 404, error: "the work item is not in the project" };
  if (!insightsAppliesTo(settings, item.type)) return { ok: false, status: 403, error: "Insights does not apply to this work item type" };
  return { ok: true, item, settings };
}

/** The rule checks' answer (no AI). */
export const rulesAnswer = (item: InsightsItem, settings: InsightsSettings) => ({ rev: item.rev, results: runRuleChecks(item, settings.checks) });

export interface AnalysisPlan {
  item: InsightsItem;
  rules: ReturnType<typeof runRuleChecks>;
  /** The AI checks that apply to the type and that the rule checks didn't already find missing; [] = no model call. */
  aiChecks: InsightsCheckId[];
  /** The report from the rule results plus the AI's. */
  report: (ai: Pick<InsightsReport, "results" | "decisions" | "questions">) => InsightsReport;
}

export function planAnalysis(item: InsightsItem, settings: InsightsSettings): AnalysisPlan {
  const rules = runRuleChecks(item, settings.checks);
  // Only AI checks that apply to the work item's type: an AC check on a type without an AC field is never sent.
  // Nor one on a field the rule checks already found missing (the same finding twice).
  const aiChecks = aiChecksAfterRules(
    applicableChecks(item, settings.checks).filter((c) => checkKind(c) === "ai"),
    rules,
  );
  return {
    item,
    rules,
    aiChecks,
    report: (ai) => {
      const results = [...rules, ...ai.results];
      return { rev: item.rev, score: insightsScore(results), results, decisions: ai.decisions, questions: ai.questions };
    },
  };
}

/** The model's messages and the answer's parser for a plan with AI checks. */
export async function analysisMessages(
  plan: AnalysisPlan,
  reads: {
    context: (item: InsightsItem) => Promise<Pick<AnalyzeInput, "comments" | "linked">>;
    projectContext: () => Promise<string>;
  },
  defaultLanguage: UiLanguage = "en",
): Promise<{ messages: ChatMessage[]; check: (raw: string) => ReturnType<typeof parseAnalyzeResponse> }> {
  const context = await reads.context(plan.item);
  const projectContext = plan.aiChecks.includes("project-rules") ? await reads.projectContext() : undefined;
  const input: AnalyzeInput = { item: plan.item, ...context, checks: plan.aiChecks, ...(projectContext ? { projectContext } : {}), defaultLanguage };
  return { messages: buildAnalyzeMessages(input), check: (raw) => parseAnalyzeResponse(raw, plan.aiChecks, analyzeSources(input)) };
}
