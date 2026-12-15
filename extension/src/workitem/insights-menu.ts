import { insightsIssueCount, type CheckResult, type InsightsReport } from "@boardmate/shared/src/insights";
import { fill, t } from "../i18n/en-insights";

/** The menu row's state: the detail text and the badge's number (null = no badge). */
export interface InsightsMenuState {
  detail: string;
  count: number | null;
}

const issues = (n: number) => (n === 1 ? t("insights.menuIssue") : fill(t("insights.menuIssues"), { n }));

/**
 * The row in the More actions menu: analyzing, a report for the work item's revision (count and spec health),
 * or only the rule checks (count, and a prompt to analyze for more).
 */
export function insightsMenuState(s: { busy?: boolean; rules?: CheckResult[]; report?: InsightsReport }): InsightsMenuState {
  if (s.busy) return { detail: t("insights.menuBusy"), count: null };
  if (s.report) {
    const n = insightsIssueCount(s.report.results);
    const score = s.report.score ?? 0;
    if (n === 0) return { detail: fill(t("insights.menuClean"), { score }), count: null };
    return { detail: `${issues(n)} · ${fill(t("insights.menuScore"), { score })}`, count: n };
  }
  const n = s.rules ? insightsIssueCount(s.rules) : 0;
  if (n === 0) return { detail: t("insights.menuAnalyze"), count: null };
  return { detail: `${issues(n)} · ${t("insights.menuMore")}`, count: n };
}

/**
 * The Insights panel's chat wrote to the work item via REST: reload the form so the change shows, but only
 * if the form has no unsaved changes (refresh() would then prompt the user in the middle of the panel).
 * The result goes back to the panel, which otherwise asks the user to reload themselves.
 */
export async function refreshForm(
  form: { getId(): Promise<number>; isDirty(): Promise<boolean>; refresh(): Promise<void> },
  workItemId: number,
): Promise<"refreshed" | "dirty" | "other" | "failed"> {
  try {
    // The iframe is reused between work items: if the user has moved on, no other work item is reloaded.
    if ((await form.getId()) !== workItemId) return "other";
    if (await form.isDirty()) return "dirty";
    await form.refresh();
    return "refreshed";
  } catch {
    return "failed";
  }
}
