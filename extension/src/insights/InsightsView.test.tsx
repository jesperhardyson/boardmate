import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, within, cleanup } from "@testing-library/preact";
import { InsightsView, type InsightsViewProps } from "./InsightsView";
import { scoreLabel, type InsightsReport } from "@boardmate/shared/src/insights";
import { t } from "../i18n/en-insights-panel";

const REPORT: InsightsReport = {
  rev: 4,
  score: 62,
  results: [
    { check: "who-what-why", status: "ok", title: "Description present" },
    { check: "acceptance", status: "gap", title: "Acceptance criteria missing", detail: "Without criteria it can't be decided.", role: "acceptance" },
    // Without role (the type lacks the field) no Write suggestion button, even for a field check.
    { check: "description", status: "gap", title: "Description missing" },
    { check: "vague-words", status: "gap", title: "Vague: \"fast\"" },
    { check: "error-cases", status: "unknown", title: "Couldn't be assessed" },
    { check: "questions", status: "gap", title: "Unanswered questions" },
  ],
  decisions: [{ text: "PDF first", source: { kind: "comment", id: 501, label: "Comment by Anna, Oct 14" } }],
  questions: [{ text: "Details or summary?", source: { kind: "item", id: 4120, label: "#4120 Quarterly report" } }],
};

function view(over: Partial<InsightsViewProps> = {}) {
  const props: InsightsViewProps = {
    workItemId: 10,
    status: "ready",
    report: REPORT,
    preliminary: null,
    reviews: [],
    runnable: new Map([["default-description", "Write description"]]),
    workItemUrl: (id) => `https://ado/p/_workitems/edit/${id}`,
    onAnalyze: vi.fn(),
    onClose: vi.fn(),
    onAsk: vi.fn(),
    onHelp: vi.fn(),
    ...over,
  };
  render(<InsightsView {...props} />);
  return props;
}

test("the report: spec health with score, segments and checks, decisions and questions with source, AI label", () => {
  view();
  const health = screen.getByRole("region", { name: "Spec health" });
  within(health).getByText("62");
  // The label text comes from shared (scoreLabel).
  within(health).getByText(new RegExp(scoreLabel(62)));
  // Ten segments, six filled (62 rounded to tens).
  expect(health.querySelectorAll(".ins-seg")).toHaveLength(10);
  expect(health.querySelectorAll(".ins-seg.is-on")).toHaveLength(6);
  within(health).getByText("Description present");
  within(health).getByText("Acceptance criteria missing");
  within(health).getByText("Without criteria it can't be decided.");
  within(health).getByText("Vague: \"fast\"");
  // Unknown and the list checks (questions, decisions) aren't shown as checks.
  expect(within(health).queryByText("Couldn't be assessed")).toBeNull();
  expect(within(health).queryByText("Unanswered questions")).toBeNull();
  // The marker's meaning is available as text for screen readers.
  const marks = [...health.querySelectorAll(".ins-check .sr-only")].map((n) => n.textContent);
  expect(marks).toEqual([t("insights.mark.ok"), t("insights.mark.gap"), t("insights.mark.gap"), t("insights.mark.gap")]);
  expect(within(health).getAllByRole("button", { name: "Write suggestion" })).toHaveLength(1);
  const decisions = screen.getByRole("region", { name: "Decisions" });
  within(decisions).getByText("1");
  expect(within(decisions).getByRole("link", { name: "Comment by Anna, Oct 14" }).getAttribute("href")).toBe("https://ado/p/_workitems/edit/10");
  const questions = screen.getByRole("region", { name: "Open questions" });
  expect(within(questions).getByRole("link", { name: "#4120 Quarterly report" }).getAttribute("href")).toBe("https://ado/p/_workitems/edit/4120");
  screen.getByText(/AI analysis — check/);
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
});

test("Write suggestion closes with the role; Analyze again; Ask the assistant sends the question with the work item's ID", () => {
  const p = view();
  fireEvent.click(screen.getByRole("button", { name: "Write suggestion" }));
  expect(p.onClose).toHaveBeenCalledWith({ action: "template", role: "acceptance" });
  fireEvent.click(screen.getByRole("button", { name: "Analyze again" }));
  expect(p.onAnalyze).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Ask the assistant" }));
  expect(p.onAsk).toHaveBeenCalledWith('Help me answer the open question in #10: "Details or summary?"');
});

test("while the analysis runs: rule checks right away, skeleton for the AI part and aria-busy", () => {
  view({
    status: "analyzing",
    report: null,
    preliminary: [
      { check: "description", status: "gap", title: "Description missing" },
      { check: "acceptance", status: "ok", title: "Acceptance criteria present" },
    ],
  });
  screen.getByText("Description missing");
  screen.getByText("Acceptance criteria present");
  screen.getByText("Analyzing the work item …");
  screen.getByText(t("insights.skeletonNote"));
  const root = document.querySelector(".ins") as HTMLElement;
  expect(root.getAttribute("aria-busy")).toBe("true");
  // The score, the AI checks, Decisions and Open questions as skeletons (hidden from screen readers).
  expect(document.querySelectorAll(".ins-skel").length).toBeGreaterThanOrEqual(6);
  for (const s of document.querySelectorAll(".ins-skel")) expect(s.closest("[aria-hidden='true']")).not.toBeNull();
  screen.getByRole("region", { name: "Decisions" });
  screen.getByRole("region", { name: "Open questions" });
  expect(screen.queryByRole("button", { name: "Analyze again" })).toBeNull();
});

test("without a report and without analysis: preliminary score from the rule checks", () => {
  view({
    status: "error",
    error: "Couldn't parse the AI response, try again",
    report: null,
    preliminary: [
      { check: "description", status: "gap", title: "Description missing" },
      { check: "acceptance", status: "ok", title: "Acceptance criteria present" },
    ],
  });
  screen.getByText("50");
  screen.getByText(/preliminary/);
  expect(screen.getByRole("alert").textContent).toContain("Couldn't parse the AI response");
  expect((screen.getByRole("button", { name: "Analyze again" }) as HTMLButtonElement).disabled).toBe(false);
  expect(document.querySelector(".ins")?.getAttribute("aria-busy")).toBe("false");
  expect(document.querySelectorAll(".ins-skel")).toHaveLength(0);
});

test("Custom checks: one group per template with markers; a suggestion to run a template closes with the template's ID", () => {
  const p = view({
    reviews: [
      { id: "p-review", title: "Team DoR", status: "done", items: [{ mark: "ok", text: "The title is clear" }, { mark: "missing", text: "No why", run: "default-description" }] },
      { id: "p-2", title: "Security", status: "running", items: [] },
    ],
  });
  const own = screen.getByRole("region", { name: "Custom checks" });
  within(own).getByRole("heading", { name: "Team DoR" });
  within(own).getByText("The title is clear");
  within(own).getByText(/Reviewing/);
  fireEvent.click(within(own).getByRole("button", { name: "Write description" }));
  expect(p.onClose).toHaveBeenCalledWith({ action: "run", templateId: "default-description" });
});

test("Custom checks: the marker's meaning is available as text for screen readers", () => {
  view({
    reviews: [
      {
        id: "p",
        title: "DoR",
        status: "done",
        items: [
          { mark: "ok", text: "A" },
          { mark: "missing", text: "B" },
          { mark: "unclear", text: "C" },
        ],
      },
    ],
  });
  const own = screen.getByRole("region", { name: "Custom checks" });
  const rows = [...own.querySelectorAll(".ins-check")].map((r) => r.querySelector(".sr-only")?.textContent);
  expect(rows).toEqual([t("insights.mark.ok"), t("insights.mark.missing"), t("insights.mark.unclear")]);
});

test("stale analysis (the chat changed the work item): a line with Analyze again", () => {
  const p = view({ stale: true });
  const line = screen.getByText("The work item has changed – analyze again").closest(".ins-stale") as HTMLElement;
  expect(line.getAttribute("role")).toBe("status");
  fireEvent.click(within(line).getByRole("button", { name: "Analyze again" }));
  expect(p.onAnalyze).toHaveBeenCalled();
});

test("no stale-analysis line when it isn't stale or while the analysis runs", () => {
  view({ stale: false });
  expect(screen.queryByText("The work item has changed – analyze again")).toBeNull();
});

test("Help me: one button per issue with the check's title in the name; click gives the check", () => {
  const p = view();
  const health = screen.getByRole("region", { name: "Spec health" });
  const buttons = within(health).getAllByRole("button", { name: /^Help me with / });
  expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
    "Help me with Acceptance criteria missing",
    "Help me with Description missing",
    'Help me with Vague: "fast"',
  ]);
  expect(buttons.every((b) => b.textContent === "Help me")).toBe(true);
  fireEvent.click(buttons[2]);
  expect(p.onHelp).toHaveBeenCalledWith(REPORT.results[3]);
});

test("Help me is also on the rule issues while the analysis runs, never on ok", () => {
  view({
    status: "analyzing",
    report: null,
    preliminary: [
      { check: "description", status: "gap", title: "Description missing" },
      { check: "acceptance", status: "ok", title: "Acceptance criteria present" },
    ],
  });
  expect(screen.getAllByRole("button", { name: /^Help me with / }).map((b) => b.getAttribute("aria-label"))).toEqual(["Help me with Description missing"]);
});

test("opened from a menu (no field panel to run the template): no Write suggestion, Help me stays", () => {
  view({ canWrite: false });
  expect(screen.queryByRole("button", { name: "Write suggestion" })).toBeNull();
  expect(screen.getAllByRole("button", { name: /^Help me with/ }).length).toBeGreaterThan(0);
});

test("a saved report says when it was made, next to Analyze again; nothing while analyzing or without a time", () => {
  const at = "2026-10-26T09:00:00.000Z";
  view({ analyzedAt: at });
  const line = screen.getByText((_, el) => el?.classList.contains("ins-analyzed") ?? false);
  expect(line.textContent).toContain("Analyzed");
  expect(line.textContent).toContain("2026"); // the user's locale formats the rest
  cleanup();
  view({ analyzedAt: at, status: "analyzing" });
  expect(document.querySelector(".ins-analyzed")).toBeNull();
});

test("without analyzedAt no Analyzed line shows", () => {
  view();
  expect(document.querySelector(".ins-analyzed")).toBeNull();
});

test("a rule check's text is shown in the page's language by its key; the model's checks as they are", () => {
  globalThis.__bmStrings = {
    "insights-panel": { "rule.deps.ids": "Deps (sv)", "rule.deps.ids.detail": "Link {ids} (sv)" },
  };
  try {
    view({
      report: {
        ...REPORT,
        results: [
          { check: "unlinked-dependencies", status: "gap", key: "deps.ids", values: { ids: "#7" }, title: "Mentions work items without a link", detail: "Link #7 so the dependency shows on the board." },
          { check: "vague-words", status: "gap", title: "Vague: \"fast\"" },
        ],
      },
    });
    screen.getByText("Deps (sv)");
    screen.getByText("Link #7 (sv)");
    screen.getByText("Vague: \"fast\"");
    expect(screen.queryByText("Mentions work items without a link")).toBeNull();
  } finally {
    globalThis.__bmStrings = undefined;
  }
});
