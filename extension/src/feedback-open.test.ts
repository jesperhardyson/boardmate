import { test, expect, vi } from "vitest";

const openNewWindow = vi.fn();
vi.mock("azure-devops-extension-sdk", () => ({
  getExtensionContext: () => ({ version: "1.4.2" }),
  getService: async () => ({ openNewWindow }),
}));

import { FEEDBACK_ISSUES_URL, feedbackIssueUrl, openFeedback, shownError } from "./feedback-open";

const bodyOf = (url: string) => new URL(url).searchParams.get("body") ?? "";

test("the issue link goes to the repository's new issue page with the technical details in the body", () => {
  const url = feedbackIssueUrl({ surface: "sidebar", version: "1.4.2", lastError: "Couldn't reach the AI service." });
  expect(url.startsWith(`${FEEDBACK_ISSUES_URL}?`)).toBe(true);
  expect(new URL(url).origin).toBe("https://github.com");
  const body = bodyOf(url);
  expect(body).toContain("this issue is public");
  expect(body).toContain("- Opened from: sidebar");
  expect(body).toContain("- Version: 1.4.2");
  expect(body).toContain("- Last error shown: Couldn't reach the AI service.");
});

test("without a version or an error, those lines are left out", () => {
  const body = bodyOf(feedbackIssueUrl({ surface: "hub" }));
  expect(body).toContain("- Opened from: hub");
  expect(body).not.toContain("Version");
  expect(body).not.toContain("Last error");
});

test("shownError: the last visible alert's text, capped; none → undefined", () => {
  document.body.innerHTML = `<p role="alert">first</p><p role="alert"> ${"x".repeat(600)} </p>`;
  expect(shownError()).toBe("x".repeat(500));
  document.body.innerHTML = `<p role="alert">  </p>`;
  expect(shownError()).toBeUndefined();
});

test("openFeedback opens the prefilled issue in a new tab with the opener's last error", async () => {
  document.body.innerHTML = `<p role="alert">Boom</p>`;
  await openFeedback("field-panel");
  expect(openNewWindow).toHaveBeenCalledTimes(1);
  const body = bodyOf(openNewWindow.mock.calls[0]![0] as string);
  expect(body).toContain("- Opened from: field-panel");
  expect(body).toContain("- Version: 1.4.2");
  expect(body).toContain("- Last error shown: Boom");
});
