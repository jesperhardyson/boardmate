import { useEffect, useRef, useState } from "preact/hooks";
import type { CheckResult, InsightsReport, InsightsRulesResponse } from "@boardmate/shared/src/insights";
import type { CheckItem } from "@boardmate/shared/src/template-output";
import { cachedAnalyzedAt, loadReport, saveReport } from "./insights-cache";
import type { ReviewGroup } from "./InsightsView";
import type { ReviewTemplateRef } from "./review-runner";
import { isProjectOffError } from "../api/project-off";

export interface InsightsDialogDeps {
  fetchRules: (projectId: string, workItemId: number) => Promise<InsightsRulesResponse | null>;
  analyze: (projectId: string, workItemId: number) => Promise<InsightsReport>;
  runReview: (template: ReviewTemplateRef) => Promise<CheckItem[]>;
  /** The report shared by everyone in the org (shared-report.ts); missing = only the session cache. */
  shared?: {
    load: (rules: InsightsRulesResponse) => Promise<{ report: InsightsReport; analyzedAt: string } | null>;
    save: (report: InsightsReport, rules: InsightsRulesResponse, analyzedAt: string) => Promise<void>;
  };
}

/**
 * The dialog's flow: the rule checks first (preliminary score), then a saved report for
 * the same revision — or the analysis directly (the user has clicked) — and the custom reviews.
 */
export function useInsightsDialog(
  cfg: { projectId: string; workItemId: number; reviews: ReviewTemplateRef[]; /** Boardmate off for the project: nothing is called. */ off?: boolean },
  deps: InsightsDialogDeps,
) {
  // Off for the project (the settings, or a call answered "not enabled"): the panel shows the notice.
  const [off, setOff] = useState(!!cfg.off);
  const [status, setStatus] = useState<"analyzing" | "ready" | "error">("analyzing");
  const [error, setError] = useState<string | undefined>(undefined);
  const [report, setReport] = useState<InsightsReport | null>(null);
  // When the shown report was made (ISO): "Analyzed …" next to Analyze again.
  const [analyzedAt, setAnalyzedAt] = useState<string | undefined>(undefined);
  const [preliminary, setPreliminary] = useState<CheckResult[] | null>(null);
  const [reviews, setReviews] = useState<ReviewGroup[]>([]);
  const gen = useRef(0);
  const reviewGen = useRef(0);
  // The rule response (revision and checks for the type): the report is saved and read only against it.
  const rulesRef = useRef<InsightsRulesResponse | null>(null);

  /** The custom reviews, on analysis. A run before "Analyze again" never overwrites the new one. */
  async function runReviews(): Promise<void> {
    const mine = ++reviewGen.current;
    setReviews(cfg.reviews.map((r) => ({ id: r.id, title: r.title, status: "running", items: [] })));
    await Promise.all(
      cfg.reviews.map(async (r) => {
        const done = (patch: Partial<ReviewGroup>) => {
          if (mine === reviewGen.current) setReviews((prev) => prev.map((g) => (g.id === r.id ? { ...g, ...patch } : g)));
        };
        try {
          done({ status: "done", items: await deps.runReview(r) });
        } catch (e) {
          done({ status: "error", error: e instanceof Error ? e.message : String(e) });
        }
      }),
    );
  }

  async function analyze(): Promise<void> {
    const mine = ++gen.current;
    setStatus("analyzing");
    setError(undefined);
    void runReviews();
    try {
      const r = await deps.analyze(cfg.projectId, cfg.workItemId);
      if (mine !== gen.current) return;
      const at = new Date().toISOString();
      // Without a rule response the report can't be checked later: it shows but isn't saved.
      if (rulesRef.current) {
        saveReport(cfg.projectId, cfg.workItemId, r, rulesRef.current, at);
        void deps.shared?.save(r, rulesRef.current, at);
      }
      setReport(r);
      setAnalyzedAt(at);
      setStatus("ready");
    } catch (e) {
      if (mine !== gen.current) return;
      if (isProjectOffError(e)) {
        setOff(true);
        setStatus("ready");
        return;
      }
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    }
  }

  useEffect(() => {
    if (cfg.off) return;
    void (async () => {
      const rules = await deps.fetchRules(cfg.projectId, cfg.workItemId);
      rulesRef.current = rules;
      if (rules) setPreliminary(rules.results);
      const cached = rules ? loadReport(cfg.projectId, cfg.workItemId, rules) : null;
      // Then the org's shared report for the same revision (another user, an earlier session).
      const shared = !cached && rules && deps.shared ? await deps.shared.load(rules) : null;
      if (shared && rules) saveReport(cfg.projectId, cfg.workItemId, shared.report, rules, shared.analyzedAt);
      const found = cached ?? shared?.report;
      if (found) {
        // A saved report: no model calls at all (the custom reviews run on Analyze again).
        setReport(found);
        setAnalyzedAt(cached ? cachedAnalyzedAt(cfg.projectId, cfg.workItemId) : shared?.analyzedAt);
        setStatus("ready");
      } else {
        await analyze();
      }
    })();
  }, []);

  return { status, error, report, analyzedAt, preliminary, reviews, off, analyze: () => void analyze() };
}
