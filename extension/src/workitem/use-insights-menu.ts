import { useEffect, useRef, useState } from "preact/hooks";
import { insightsAppliesTo, type CheckResult, type InsightsReport, type InsightsRulesResponse, type InsightsSettings } from "@boardmate/shared/src/insights";
import { loadReport } from "../insights/insights-cache";
import { insightsMenuState } from "./insights-menu";

/** What the Insights panel gets (the SDK's configuration; the field panel adds type, title and templates). */
export interface InsightsDialogConfig {
  projectId: string;
  workItemId: number;
}
/** "Write suggestion" in the panel: runs the field's template for the role, or a template a custom review suggested. */
export type InsightsTemplateRequest = { role: "description" | "acceptance" } | { templateId: string };

export interface InsightsMenuDeps {
  fetchRules: (projectId: string, workItemId: number) => Promise<InsightsRulesResponse | null>;
  openDialog: (config: InsightsDialogConfig, onClose: (result: unknown) => void) => void;
}

/**
 * The Insights row in the More actions menu, or undefined when it shouldn't show (off,
 * type not selected, type unknown). The rule checks are fetched per work item; a saved report
 * for the same revision gives count and spec health.
 */
export function useInsightsMenu(p: {
  projectId: string;
  workItemId: number;
  /** The form's save counter: new revision → the rule checks are fetched again. */
  revision: number;
  type: string | undefined;
  settings: InsightsSettings | undefined;
  deps: InsightsMenuDeps;
  /** "Write suggestion" in the panel: runs the field panel's template for the role. */
  onTemplate: (req: InsightsTemplateRequest) => void;
}): { detail: string; count: number | null; onOpen: () => void } | undefined {
  // An unsaved work item (id 0) has nothing to analyze.
  const applies = p.workItemId > 0 && !!p.settings && !!p.type && insightsAppliesTo(p.settings, p.type);
  const [rules, setRules] = useState<{ rev: number; results: CheckResult[] } | null>(null);
  const [report, setReport] = useState<InsightsReport | null>(null);

  const seq = useRef(0);
  /** The rule checks and a saved report for the work item's current revision (a stale response is ignored). */
  function refresh(): void {
    const mine = ++seq.current;
    void p.deps.fetchRules(p.projectId, p.workItemId).then(
      (r) => {
        if (mine !== seq.current || !r) return;
        setRules(r);
        setReport(loadReport(p.projectId, p.workItemId, r));
      },
      () => {
        // The checks couldn't be read: no number rather than one for an older revision.
        if (mine !== seq.current) return;
        setRules(null);
        setReport(null);
      },
    );
  }

  useEffect(() => {
    setRules(null);
    setReport(null);
    if (!applies) {
      seq.current++;
      return;
    }
    refresh();
  }, [applies, p.projectId, p.workItemId, p.revision]);

  if (!applies) return undefined;
  const state = insightsMenuState({ ...(rules ? { rules: rules.results } : {}), ...(report ? { report } : {}) });
  return {
    ...state,
    onOpen: () =>
      p.deps.openDialog({ projectId: p.projectId, workItemId: p.workItemId }, (result) => {
        // The panel saves the report (same sessionStorage) for the work item's revision: refetch, so
        // a report for a newer revision than the menu's is shown and an older one never is.
        refresh();
        // The result comes from another iframe: checked before it's used.
        const r = (result ?? {}) as { action?: unknown; role?: unknown; templateId?: unknown };
        if (r.action === "template" && (r.role === "description" || r.role === "acceptance")) p.onTemplate({ role: r.role });
        else if (r.action === "run" && typeof r.templateId === "string") p.onTemplate({ templateId: r.templateId });
      }),
  };
}
