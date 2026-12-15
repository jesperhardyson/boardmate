import * as SDK from "azure-devops-extension-sdk";
import type { IHostNavigationService } from "azure-devops-extension-api/Common/CommonServices";
import type { FeedbackSurface } from "@boardmate/shared/src/feedback";

// Send feedback: opens a new GitHub issue in a new tab, its body prefilled with the technical details below. Nothing
// is sent anywhere until the user submits the issue on GitHub, where they see (and can edit) all of it. Only the SDK
// here, so the sidebar and the field panel carry a few hundred bytes.

/** Where issues are filed (the public repository). */
export const FEEDBACK_ISSUES_URL = "https://github.com/jesperhardyson/boardmate/issues/new";

/** The host's navigation service (a stable id; the package's enums don't bundle cleanly). */
const HOST_NAVIGATION_SERVICE_ID = "ms.vss-features.host-navigation-service";

/** The last error message visible in this iframe (the text of its last `role="alert"`), capped; for Send feedback. */
export function shownError(doc: Document = document): string | undefined {
  const alerts = doc.querySelectorAll('[role="alert"]');
  for (let i = alerts.length - 1; i >= 0; i--) {
    const text = alerts[i]!.textContent?.trim();
    if (text) return text.slice(0, 500);
  }
  return undefined;
}

export interface FeedbackDetails {
  surface: FeedbackSurface;
  version?: string;
  lastError?: string;
}

/** The prefilled issue's address: a short template and the technical details; never work item content. */
export function feedbackIssueUrl(d: FeedbackDetails): string {
  const lines = [
    "<!-- Describe the bug or the idea. Remove anything you don't want to share: this issue is public. -->",
    "",
    "",
    "---",
    "Technical details",
    `- Opened from: ${d.surface}`,
    ...(d.version ? [`- Version: ${d.version}`] : []),
    ...(d.lastError ? [`- Last error shown: ${d.lastError}`] : []),
  ];
  return `${FEEDBACK_ISSUES_URL}?${new URLSearchParams({ body: lines.join("\n") }).toString()}`;
}

/** Send feedback from the hub, the sidebar or the field panel: a new tab with the prefilled issue. */
export async function openFeedback(surface: FeedbackSurface): Promise<void> {
  let version: string | undefined;
  try {
    version = SDK.getExtensionContext().version || undefined;
  } catch {
    version = undefined;
  }
  const lastError = shownError();
  const nav = await SDK.getService<IHostNavigationService>(HOST_NAVIGATION_SERVICE_ID);
  nav.openNewWindow(feedbackIssueUrl({ surface, ...(version ? { version } : {}), ...(lastError ? { lastError } : {}) }), "");
}
