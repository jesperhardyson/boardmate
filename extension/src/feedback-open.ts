import * as SDK from "azure-devops-extension-sdk";
import type { IHostNavigationService } from "azure-devops-extension-api/Common/CommonServices";
import type { FeedbackSurface } from "@boardmate/shared/src/feedback";

// Send feedback: opens a new GitHub issue in a new tab, its body prefilled with the technical details below. The
// details are fixed values only (surface, version, whether an error was showing) — never on-screen text, which can quote
// work item content or ADO's messages and would sit in the URL (history, logs) even if the issue is never submitted.
// Only the SDK here, so the sidebar carries a few hundred bytes; the hub and the field panel load it on click.

/** Where issues are filed (the public repository). */
export const FEEDBACK_ISSUES_URL = "https://github.com/jesperhardyson/boardmate/issues/new";

/** The host's navigation service (a stable id; the package's enums don't bundle cleanly). */
const HOST_NAVIGATION_SERVICE_ID = "ms.vss-features.host-navigation-service";

/** Whether an error is visible in this iframe (a `role="alert"` with text); for Send feedback. Never its text. */
export function errorShown(doc: Document = document): boolean {
  return Array.from(doc.querySelectorAll('[role="alert"]')).some((a) => !!a.textContent?.trim());
}

export interface FeedbackDetails {
  surface: FeedbackSurface;
  version?: string;
  /** An error was showing when Send feedback was opened (a fixed yes, never the message). */
  errorShown?: boolean;
}

/** The prefilled issue's address: a short template and fixed technical details; never on-screen or work item text. */
export function feedbackIssueUrl(d: FeedbackDetails): string {
  const lines = [
    "<!-- Describe the bug or the idea. Remove anything you don't want to share: this issue is public. -->",
    "",
    "",
    "---",
    "Technical details",
    `- Opened from: ${d.surface}`,
    ...(d.version ? [`- Version: ${d.version}`] : []),
    ...(d.errorShown ? ["- An error was showing: yes"] : []),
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
  const error = errorShown();
  const nav = await SDK.getService<IHostNavigationService>(HOST_NAVIGATION_SERVICE_ID);
  nav.openNewWindow(feedbackIssueUrl({ surface, ...(version ? { version } : {}), ...(error ? { errorShown: true } : {}) }), "");
}
