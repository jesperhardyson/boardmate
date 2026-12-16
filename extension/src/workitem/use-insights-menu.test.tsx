import { test, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/preact";
import { useInsightsMenu, type InsightsMenuDeps } from "./use-insights-menu";
import { DEFAULT_INSIGHTS_SETTINGS, type InsightsSettings } from "@boardmate/shared/src/insights";
import { saveReport } from "../insights/insights-cache";

afterEach(() => sessionStorage.clear());

const RULES = { rev: 4, results: [{ check: "description" as const, status: "gap" as const, title: "Description missing" }] };

function Harness(props: { settings?: InsightsSettings; type?: string; deps: InsightsMenuDeps; onTemplate?: (req: unknown) => void; workItemId?: number; revision?: number }) {
  const menu = useInsightsMenu({
    projectId: "p1",
    workItemId: props.workItemId ?? 10,
    revision: props.revision ?? 0,
    type: props.type ?? "Requirement",
    settings: props.settings ?? DEFAULT_INSIGHTS_SETTINGS,
    deps: props.deps,
    onTemplate: props.onTemplate ?? vi.fn(),
  });
  if (!menu) return <p>no row</p>;
  return (
    <button type="button" onClick={menu.onOpen}>
      {menu.detail}|{menu.count ?? "-"}
    </button>
  );
}

const deps = (over: Partial<InsightsMenuDeps> = {}): InsightsMenuDeps => ({
  fetchRules: vi.fn(async () => RULES),
  openDialog: vi.fn(),
  ...over,
});

test("off, type not selected or unknown type gives no row and no call", async () => {
  const d = deps();
  const { unmount } = render(<Harness deps={d} settings={{ ...DEFAULT_INSIGHTS_SETTINGS, enabled: false }} />);
  screen.getByText("no row");
  unmount();
  render(<Harness deps={d} settings={{ ...DEFAULT_INSIGHTS_SETTINGS, types: ["Bug"] }} />);
  screen.getByText("no row");
  expect(d.fetchRules).not.toHaveBeenCalled();
});

test("the rule checks give the number; a saved report for the same revision is used", async () => {
  render(<Harness deps={deps()} />);
  await screen.findByText("1 thing to fix · analyze for more|1");
  saveReport("p1", 10, { rev: 4, score: 80, results: [{ check: "vague-words", status: "gap", title: "x" }], decisions: [], questions: [] }, RULES);
  render(<Harness deps={deps()} />);
  await screen.findByText("1 thing to fix · spec health 80|1");
});

test("click opens the dialog; closed with a report it's read; 'template' runs the template for the role", async () => {
  const onTemplate = vi.fn();
  let close: (result: unknown) => void = () => {};
  const d = deps({
    openDialog: vi.fn((_config, onClose) => {
      close = onClose;
    }),
  });
  render(<Harness deps={d} onTemplate={onTemplate} />);
  fireEvent.click(await screen.findByText(/analyze for more/));
  expect(d.openDialog).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1", workItemId: 10 }), expect.any(Function));
  saveReport("p1", 10, { rev: 4, score: 100, results: [{ check: "description", status: "ok", title: "ok" }], decisions: [], questions: [] }, RULES);
  close({ action: "template", role: "acceptance" });
  await screen.findByText("Spec health 100 · nothing to fix|-");
  expect(onTemplate).toHaveBeenCalledWith({ role: "acceptance" });
  close({ action: "run", templateId: "default-description" });
  expect(onTemplate).toHaveBeenLastCalledWith({ templateId: "default-description" });
  close({ action: "run", templateId: 5 });
  close(undefined);
  expect(onTemplate).toHaveBeenCalledTimes(2);
});

test("an unsaved work item (id 0) gets no row and no call", () => {
  const d = deps();
  render(<Harness deps={d} workItemId={0} />);
  screen.getByText("no row");
  expect(d.fetchRules).not.toHaveBeenCalled();
});

test("after a save (new revision) the rule checks are fetched again and an old report isn't shown", async () => {
  saveReport("p1", 10, { rev: 4, score: 80, results: [{ check: "vague-words", status: "gap", title: "x" }], decisions: [], questions: [] }, RULES);
  let rev = 4;
  const fetchRules = vi.fn(async () => ({ rev, results: RULES.results }));
  const { rerender } = render(<Harness deps={deps({ fetchRules })} revision={0} />);
  await screen.findByText("1 thing to fix · spec health 80|1");
  rev = 5;
  rerender(<Harness deps={deps({ fetchRules })} revision={1} />);
  await screen.findByText("1 thing to fix · analyze for more|1");
  expect(fetchRules).toHaveBeenCalledTimes(2);
});

test("a dialog closed after a new analysis (new revision) fetches the rule checks again and shows the new report", async () => {
  let rev = 4;
  let close: (result: unknown) => void = () => {};
  const d = deps({
    fetchRules: vi.fn(async () => ({ rev, results: RULES.results })),
    openDialog: vi.fn((_c, onClose) => {
      close = onClose;
    }),
  });
  render(<Harness deps={d} />);
  fireEvent.click(await screen.findByText(/analyze for more/));
  rev = 6;
  saveReport("p1", 10, { rev: 6, score: 90, results: [{ check: "description", status: "ok", title: "ok" }], decisions: [], questions: [] }, RULES);
  close(undefined);
  await screen.findByText("Spec health 90 · nothing to fix|-");
});

test("a saved report for other checks than the rule response isn't shown in the menu", async () => {
  saveReport("p1", 10, { rev: 4, score: 80, results: [{ check: "vague-words", status: "gap", title: "x" }], decisions: [], questions: [] }, { results: [] });
  render(<Harness deps={deps()} />);
  await screen.findByText("1 thing to fix · analyze for more|1");
});

test("the rule checks failing on a refresh: the old count is dropped (no stale number, no unhandled rejection)", async () => {
  let close: (result: unknown) => void = () => {};
  const fetchRules = vi.fn<InsightsMenuDeps["fetchRules"]>(async () => RULES);
  const d = deps({
    fetchRules,
    openDialog: vi.fn((_config, onClose) => {
      close = onClose;
    }),
  });
  render(<Harness deps={d} />);
  fireEvent.click(await screen.findByText("1 thing to fix · analyze for more|1"));
  fetchRules.mockRejectedValueOnce(new Error("down"));
  close(undefined);
  await vi.waitFor(() => expect(screen.getByRole("button").textContent).toMatch(/\|-$/));
});
