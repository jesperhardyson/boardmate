import { useEffect } from "preact/hooks";
import type { CompleteRequest, SseChunk } from "@boardmate/shared";
import { getDataStore, getProjectSettingsUrl, workItemUrl } from "../host";
import type { SidebarItem } from "../api/sidebar-items-client";
import type { InsightsCloseResult } from "./InsightsView";
import { InsightsTab } from "./InsightsTab";
import type { SidebarInsightsProps } from "./Sidebar";
import { runReviewTemplate } from "./review-runner";
import { loadSharedReport, saveSharedReport } from "./shared-report";
import { useInsightsDialog } from "./use-insights-dialog";
import type { PanelConfig } from "./panel-logic";
import { lazyPanel } from "../settings/lazy-panel";
import type { InsightsDialogDeps } from "./use-insights-dialog";
import { PROJECT_NOT_ENABLED } from "../api/project-off";

/** Where the tab's rule checks, analysis and custom reviews come from: the browser, with this user's AI connection. */
export interface InsightsCalls extends Pick<InsightsDialogDeps, "fetchRules" | "analyze"> {
  stream: (req: CompleteRequest) => AsyncIterable<SseChunk>;
}

/** The tab waits for this user's AI connection (a lazy chunk). */
const LocalInsightsGate = lazyPanel<{ children: (calls: InsightsCalls) => import("preact").ComponentChildren }>(() =>
  import("../insights-local/host").then((m) => m.LocalInsightsGate),
);

/** Off for the project: the tab shows its notice and calls nothing. */
const offCalls: InsightsCalls = {
  fetchRules: async () => null,
  analyze: () => Promise.reject(new Error(PROJECT_NOT_ENABLED)),
  // Nothing to stream.
  stream: async function* () {
    return;
  },
};

// The sidebar's Insights tab, connected (in the tabs' lazy chunk, tabs-entry.ts).

export interface InsightsTabConfig {
  cfg: PanelConfig;
  item: SidebarItem;
  orgUrl: string | undefined;
  off: boolean;
}

/** The Insights tab, connected: it waits for this user's AI connection, and the analysis runs the first time the tab
 * opens (not when the sidebar opens on Chat). Off for the project: the tab's notice, with no connection asked for. */
export function ConnectedInsights(props: InsightsTabConfig & SidebarInsightsProps) {
  if (props.off) return <InsightsWith {...props} calls={offCalls} />;
  return <LocalInsightsGate>{(calls) => <InsightsWith {...props} calls={calls} />}</LocalInsightsGate>;
}

function InsightsWith({ cfg, item, orgUrl, off, stale, onAsk, onState, calls }: InsightsTabConfig & SidebarInsightsProps & { calls: InsightsCalls }) {
  // The field panel's templates (custom reviews, Write suggestion) only exist when it opened the sidebar.
  const fromField = !cfg.source;
  const runnable = fromField ? cfg.runnable : [];
  const state = useInsightsDialog(
    { projectId: cfg.projectId, workItemId: item.id, reviews: fromField ? cfg.reviews : [], off },
    {
      fetchRules: calls.fetchRules,
      analyze: calls.analyze,
      runReview: (template) =>
        runReviewTemplate(
          template,
          { projectId: cfg.projectId, workItemId: item.id, type: item.type || undefined, runnable: runnable.map((r) => r.id) },
          calls.stream,
        ),
      // The org's shared report: the same revision shows the same result for everyone, without a new analysis.
      shared: {
        load: (rules) => getDataStore().then((ds) => loadSharedReport(ds, cfg.projectId, item.id, rules), () => null),
        save: (report, rules, at) => getDataStore().then((ds) => saveSharedReport(ds, cfg.projectId, item.id, report, rules, at), () => {}),
      },
    },
  );
  useEffect(() => onState({ analyzing: state.status === "analyzing" }), [state.status]);
  return (
    <InsightsTab
      workItemId={item.id}
      off={state.off}
      settingsUrl={getProjectSettingsUrl(orgUrl) || undefined}
      stale={stale}
      onAsk={onAsk}
      view={{
        status: state.status,
        error: state.error,
        report: state.report,
        analyzedAt: state.analyzedAt,
        preliminary: state.preliminary,
        reviews: state.reviews,
        runnable: new Map(runnable.map((r) => [r.id, r.title])),
        canWrite: fromField,
        workItemUrl: (id) => (orgUrl ? workItemUrl(orgUrl, cfg.projectId, id) : undefined),
        onAnalyze: state.analyze,
        onClose: (result: InsightsCloseResult) => cfg.close?.(result),
      }}
    />
  );
}

