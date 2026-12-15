import { test, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/preact";
import { useInsightsDialog, type InsightsDialogDeps } from "./use-insights-dialog";
import { saveReport, loadReport } from "./insights-cache";
import type { InsightsReport } from "@boardmate/shared/src/insights";

afterEach(() => sessionStorage.clear());

const RULES = { rev: 4, results: [{ check: "description" as const, status: "gap" as const, title: "Description missing" }] };
const REPORT: InsightsReport = { rev: 4, score: 62, results: RULES.results, decisions: [], questions: [] };

function Harness({ deps }: { deps: InsightsDialogDeps }) {
  const s = useInsightsDialog({ projectId: "p1", workItemId: 10, reviews: [{ id: "p-review", title: "Team DoR" }] }, deps);
  return (
    <div>
      <p>status:{s.status}</p>
      <p>score:{s.report?.score ?? "-"}</p>
      <p>prel:{s.preliminary?.length ?? "-"}</p>
      <p>err:{s.error ?? "-"}</p>
      <p>at:{s.analyzedAt ?? "-"}</p>
      <p>reviews:{s.reviews.map((r) => `${r.title}=${r.status}:${r.items.length}`).join(",")}</p>
      <button type="button" onClick={s.analyze}>again</button>
    </div>
  );
}

const deps = (over: Partial<InsightsDialogDeps> = {}): InsightsDialogDeps => ({
  fetchRules: vi.fn(async () => RULES),
  analyze: vi.fn(async () => REPORT),
  runReview: vi.fn(async () => [{ mark: "ok" as const, text: "The title is clear" }]),
  ...over,
});

test("without a saved report: rule checks first, then the analysis (saved) and the custom reviews", async () => {
  const d = deps();
  render(<Harness deps={d} />);
  await screen.findByText("score:62");
  screen.getByText("prel:1");
  screen.getByText("status:ready");
  await screen.findByText("reviews:Team DoR=done:1");
  expect(d.analyze).toHaveBeenCalledTimes(1);
  expect(loadReport("p1", 10, RULES)).toEqual(REPORT);
});

test("a saved report for the same revision shows without a new analysis or custom reviews; Analyze again runs both", async () => {
  saveReport("p1", 10, REPORT, RULES);
  const d = deps();
  render(<Harness deps={d} />);
  await screen.findByText("score:62");
  expect(d.analyze).not.toHaveBeenCalled();
  expect(d.runReview).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("again"));
  await waitFor(() => expect(d.analyze).toHaveBeenCalledTimes(1));
});

test("an error in the analysis shows; the rule checks stay", async () => {
  render(<Harness deps={deps({ analyze: vi.fn(async () => Promise.reject(new Error("Couldn't parse the AI response, try again"))) })} />);
  await screen.findByText("err:Couldn't parse the AI response, try again");
  screen.getByText("status:error");
  screen.getByText("prel:1");
});

test("a custom review that fails shows as an error, not as empty", async () => {
  render(<Harness deps={deps({ runReview: vi.fn(async () => Promise.reject(new Error("backend responded 500"))) })} />);
  await screen.findByText("reviews:Team DoR=error:0");
});

test("an old review (before Analyze again) never overwrites the new one", async () => {
  const pending: ((items: { mark: "ok"; text: string }[]) => void)[] = [];
  const runReview = vi.fn(() => new Promise<{ mark: "ok"; text: string }[]>((r) => pending.push(r)));
  render(<Harness deps={deps({ runReview })} />);
  await screen.findByText("score:62");
  fireEvent.click(screen.getByText("again"));
  await waitFor(() => expect(runReview).toHaveBeenCalledTimes(2));
  pending[0]([{ mark: "ok", text: "old" }, { mark: "ok", text: "old 2" }]);
  await new Promise((r) => setTimeout(r, 10));
  screen.getByText("reviews:Team DoR=running:0");
  pending[1]([{ mark: "ok", text: "new" }]);
  await screen.findByText("reviews:Team DoR=done:1");
});

test("a saved report for a different set of checks (e.g. before #98) isn't used: the analysis runs", async () => {
  saveReport("p1", 10, REPORT, { results: [...RULES.results, { check: "acceptance", status: "ok", title: "AC" }] });
  const d = deps();
  render(<Harness deps={d} />);
  await screen.findByText("score:62");
  expect(d.analyze).toHaveBeenCalledTimes(1);
  // The new report is saved against the current checks.
  expect(loadReport("p1", 10, RULES)).toEqual(REPORT);
});

test("without a rule response no report is saved (it can't be checked later)", async () => {
  const d = deps({ fetchRules: vi.fn(async () => null) });
  render(<Harness deps={d} />);
  await screen.findByText("score:62");
  expect(Object.keys(sessionStorage).some((k) => k.includes(".p1.10"))).toBe(false);
});

function OffHarness({ deps, off }: { deps: InsightsDialogDeps; off?: boolean }) {
  const s = useInsightsDialog({ projectId: "p1", workItemId: 10, reviews: [], off }, deps);
  return <p>off:{String(s.off)} status:{s.status} err:{s.error ?? "-"}</p>;
}

test("off for the project: neither the rule checks nor the analysis are called", async () => {
  const d = deps();
  render(<OffHarness deps={d} off />);
  screen.getByText(/off:true/);
  await new Promise((r) => setTimeout(r, 10));
  expect(d.fetchRules).not.toHaveBeenCalled();
  expect(d.analyze).not.toHaveBeenCalled();
});

test("the analysis answers not enabled: off instead of an error", async () => {
  const { PROJECT_NOT_ENABLED } = await import("../api/project-off");
  const d = deps({
    fetchRules: vi.fn(async () => null),
    analyze: vi.fn(async () => {
      throw new Error(PROJECT_NOT_ENABLED);
    }),
  });
  render(<OffHarness deps={d} />);
  await screen.findByText(/off:true/);
  screen.getByText(/err:-/);
});

test("a shared report (another user, same revision) shows without an analysis, with when it was made, and fills the session cache", async () => {
  const at = "2026-10-26T09:00:00.000Z";
  const shared = { load: vi.fn(async () => ({ report: REPORT, analyzedAt: at })), save: vi.fn(async () => {}) };
  const d = deps({ shared });
  render(<Harness deps={d} />);
  await screen.findByText("score:62");
  screen.getByText(`at:${at}`);
  expect(shared.load).toHaveBeenCalledWith(RULES);
  expect(d.analyze).not.toHaveBeenCalled();
  expect(shared.save).not.toHaveBeenCalled();
  expect(loadReport("p1", 10, RULES)).toEqual(REPORT);
});

test("without a shared report the analysis runs and is shared with when it was made", async () => {
  const shared = { load: vi.fn(async () => null), save: vi.fn(async () => {}) };
  render(<Harness deps={deps({ shared })} />);
  await screen.findByText("score:62");
  await waitFor(() => expect(shared.save).toHaveBeenCalledTimes(1));
  const [report, rules, at] = shared.save.mock.calls[0] as unknown as [InsightsReport, typeof RULES, string];
  expect(report).toEqual(REPORT);
  expect(rules).toEqual(RULES);
  expect(Number.isNaN(Date.parse(at))).toBe(false);
  screen.getByText(`at:${at}`);
});

test("the session cache keeps when the report was made", async () => {
  saveReport("p1", 10, REPORT, RULES, "2026-10-25T08:00:00.000Z");
  render(<Harness deps={deps()} />);
  await screen.findByText("at:2026-10-25T08:00:00.000Z");
});
