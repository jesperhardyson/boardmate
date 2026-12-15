import type { CheckResult, InsightsHelp } from "@boardmate/shared/src/insights";
import { fill, t } from "../i18n/en-insights-panel";
import { InsightsView, type InsightsViewProps } from "./InsightsView";
import { ProjectOffNotice } from "../ui/ProjectOffNotice";

export interface InsightsTabProps {
  workItemId: number;
  /** The analysis (everything except id, Ask and Help, which this tab handles). */
  view: Omit<InsightsViewProps, "onAsk" | "onHelp" | "workItemId" | "stale">;
  /** Boardmate is off for the project: the notice instead of the analysis. */
  off?: boolean;
  settingsUrl?: string;
  /** The chat has changed the work item since the analysis. */
  stale?: boolean;
  /** A question for the chat tab; `help` when it came from "Help me" on an issue. */
  onAsk: (text: string, help?: InsightsHelp) => void;
}

/** The sidebar's Insights tab: the off notice, then spec health, decisions, open questions and custom checks. */
export function InsightsTab({ workItemId, view, off, settingsUrl, stale, onAsk }: InsightsTabProps) {
  if (off) return <ProjectOffNotice href={settingsUrl} />;
  /** "Help me" on an issue: a natural question in the chat, and the check as structure to the engine. */
  const help = (r: CheckResult) =>
    onAsk(fill(t("insights.helpAsk"), { title: r.title, id: workItemId }), {
      check: r.check,
      workItemId,
      title: r.title,
      ...(r.detail ? { detail: r.detail } : {}),
    });
  return <InsightsView {...view} workItemId={workItemId} onAsk={(text) => onAsk(text)} onHelp={help} stale={stale} />;
}
