import { test, expect, vi } from "vitest";

const openNewWindow = vi.fn();
vi.mock("azure-devops-extension-sdk", () => ({
  getExtensionContext: () => ({ version: "1.4.2" }),
  getService: async () => ({ openNewWindow }),
}));

import { FEEDBACK_ISSUES_URL, errorShown, feedbackIssueUrl, openFeedback } from "./feedback-open";

const bodyOf = (url: string) => new URL(url).searchParams.get("body") ?? "";

test("the issue link goes to the repository's new issue page with the technical details in the body", () => {
  const url = feedbackIssueUrl({ surface: "sidebar", version: "1.4.2", errorShown: true });
  expect(url.startsWith(`${FEEDBACK_ISSUES_URL}?`)).toBe(true);
  expect(new URL(url).origin).toBe("https://github.com");
  const body = bodyOf(url);
  expect(body).toContain("this issue is public");
  expect(body).toContain("- Opened from: sidebar");
  expect(body).toContain("- Version: 1.4.2");
  expect(body).toContain("- An error was showing: yes");
});

test("without a version or an error, those lines are left out", () => {
  const body = bodyOf(feedbackIssueUrl({ surface: "hub" }));
  expect(body).toContain("- Opened from: hub");
  expect(body).not.toContain("Version");
  expect(body).not.toContain("error");
});

test("errorShown: whether a visible alert has text", () => {
  document.body.innerHTML = `<p role="alert">first</p>`;
  expect(errorShown()).toBe(true);
  document.body.innerHTML = `<p role="alert">  </p>`;
  expect(errorShown()).toBe(false);
});

test("openFeedback: the alert's text (which can quote work item content or ADO's messages) never goes into the URL", async () => {
  document.body.innerHTML = `<p role="alert">Couldn't update Secret Project Title #42</p>`;
  await openFeedback("field-panel");
  expect(openNewWindow).toHaveBeenCalledTimes(1);
  const url = openNewWindow.mock.calls[0]![0] as string;
  const body = bodyOf(url);
  expect(body).toContain("- Opened from: field-panel");
  expect(body).toContain("- Version: 1.4.2");
  expect(body).toContain("- An error was showing: yes");
  expect(decodeURIComponent(url)).not.toContain("Secret");
});
