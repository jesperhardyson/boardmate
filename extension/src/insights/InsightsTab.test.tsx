import { test, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/preact";
import { InsightsTab, type InsightsTabProps } from "./InsightsTab";
import { OFF_TITLE } from "../i18n/en-project-off";

const SETTINGS = "https://dev.azure.com/o/p1/_settings/x.settings-hub";
const VIEW: InsightsTabProps["view"] = {
  status: "ready",
  report: null,
  preliminary: [{ check: "testable-criteria", status: "gap", title: "Criteria not measurable", detail: "The criterion says fast." }],
  reviews: [],
  runnable: new Map(),
  workItemUrl: () => undefined,
  onAnalyze: vi.fn(),
  onClose: vi.fn(),
};

test("off: the notice with the settings link instead of the analysis", () => {
  render(<InsightsTab workItemId={3} view={VIEW} off settingsUrl={SETTINGS} onAsk={vi.fn()} />);
  screen.getByText(OFF_TITLE);
  expect((screen.getByRole("link", { name: "Open project settings" }) as HTMLAnchorElement).href).toBe(SETTINGS);
  expect(document.querySelector(".ins")).toBeNull();
});

test("Help me asks the chat with the check as structure; Ask the assistant without", () => {
  const onAsk = vi.fn();
  render(
    <InsightsTab
      workItemId={3}
      view={{ ...VIEW, report: { rev: 1, score: 50, results: VIEW.preliminary!, decisions: [], questions: [{ text: "Saved?", source: { kind: "comment", id: 9, label: "Comment" } }] } }}
      onAsk={onAsk}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Help me with Criteria not measurable" }));
  expect(onAsk).toHaveBeenLastCalledWith('Help me fix "Criteria not measurable" in #3', {
    check: "testable-criteria",
    workItemId: 3,
    title: "Criteria not measurable",
    detail: "The criterion says fast.",
  });
  fireEvent.click(screen.getByRole("button", { name: "Ask the assistant" }));
  expect(onAsk).toHaveBeenLastCalledWith('Help me answer the open question in #3: "Saved?"');
});
