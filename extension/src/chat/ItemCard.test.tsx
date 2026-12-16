import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, within, cleanup } from "@testing-library/preact";
import type { WorkItemCard } from "@boardmate/shared";
import { CheckedItemCard, ItemCard, relativeDay } from "./ItemCard";
import { t } from "../i18n/en-item";

const NOW = Date.parse("2026-10-20T12:00:00Z");
const card: WorkItemCard = {
  id: 12,
  title: "Export report",
  type: "User Story",
  state: "Active",
  iterationPath: "P\\S1",
  areaPath: "P\\Team",
  assignedTo: "Kim Example",
  priority: 2,
  parentId: 3,
  changedDate: "2026-10-17T09:00:00Z",
  tags: ["export", "report"],
  description: "Line one\nLine two\nLine three\nLine four\nLine five",
  descriptionTruncated: true,
  missing: ["acceptance"],
};

function renderCard(over: Partial<Parameters<typeof ItemCard>[0]> = {}) {
  const onAsk = vi.fn();
  const utils = render(
    <ItemCard
      card={card}
      workItemUrl={(id) => `https://ado/${id}`}
      renderRef={(id, key) => <span key={key}>{`ref-${id}`}</span>}
      renderPath={(_kind, path) => path}
      onAsk={onAsk}
      now={() => NOW}
      {...over}
    />,
  );
  return { ...utils, onAsk };
}

test("header row: #id link, state pill, title, Open <type> with icon and new tab (target _blank, rel noopener)", () => {
  renderCard();
  const open = screen.getByRole("link", { name: "Open User Story (opens in a new tab)" });
  expect(open.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(open.getAttribute("href")).toBe("https://ado/12");
  expect(open.getAttribute("target")).toBe("_blank");
  expect(open.getAttribute("rel")).toContain("noopener");
  expect(screen.getByRole("link", { name: "#12" }).getAttribute("href")).toBe("https://ado/12");
  screen.getByText("Active");
  screen.getByText("Export report");
});

test("the grid only shows fields with a value; changed as relative time", () => {
  const { container } = renderCard({ card: { ...card, priority: undefined } });
  const grid = container.querySelector(".item-grid") as HTMLElement;
  within(grid).getByText("P\\S1");
  within(grid).getByText("P\\Team");
  within(grid).getByText("Kim Example");
  within(grid).getByText("ref-3");
  within(grid).getByText("3 days ago");
  expect(within(grid).queryByText(t("item.priority"))).toBeNull();
});

test("relativeDay: today, yesterday, N days ago, otherwise the date", () => {
  expect(relativeDay("2026-10-20T08:00:00Z", NOW)).toBe("today");
  expect(relativeDay("2026-10-19T08:00:00Z", NOW)).toBe("yesterday");
  expect(relativeDay("2026-10-10T08:00:00Z", NOW)).toBe("10 days ago");
  expect(relativeDay("2026-08-01T08:00:00Z", NOW)).toBe(new Date(Date.parse("2026-08-01T08:00:00Z")).toLocaleDateString());
  expect(relativeDay("junk", NOW)).toBe("");
});

test("tags as chips; description collapsed with Show more/Show less; truncated shows '…'", () => {
  const { container } = renderCard();
  expect([...container.querySelectorAll(".item-tag")].map((e) => e.textContent)).toEqual(["export", "report"]);
  const desc = container.querySelector(".item-desc") as HTMLElement;
  expect(desc.classList.contains("is-clamped")).toBe(true);
  expect(desc.textContent?.endsWith("…")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: t("item.more") }));
  expect(desc.classList.contains("is-clamped")).toBe(false);
  screen.getByRole("button", { name: t("item.less") });
});

test("the Missing row lists missing in plain words; no row when missing is empty", () => {
  renderCard({ card: { ...card, missing: ["acceptance", "assignee"] } });
  screen.getByText("Missing: acceptance criteria, assignee");
  const { container } = renderCard({ card: { ...card, missing: [] } });
  expect(container.querySelector(".item-missing")).toBeNull();
});

test("Suggest acceptance criteria only when AC is missing; Break down work item always", () => {
  const { onAsk } = renderCard();
  fireEvent.click(screen.getByRole("button", { name: t("item.askAc") }));
  expect(onAsk).toHaveBeenLastCalledWith("Suggest acceptance criteria for #12");
  fireEvent.click(screen.getByRole("button", { name: "Break down work item" }));
  expect(onAsk).toHaveBeenLastCalledWith("Break down #12");
  const other = renderCard({ card: { ...card, missing: [] } });
  expect(within(other.container as HTMLElement).queryByRole("button", { name: t("item.askAc") })).toBeNull();
});

test("collapsed: only the header row and a button that expands (aria-expanded)", () => {
  const { container } = renderCard({ collapsed: true });
  expect(container.querySelector(".item-grid")).toBeNull();
  const toggle = screen.getByRole("button", { name: t("item.expand") });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  expect(container.querySelector(".item-grid")).not.toBeNull();
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
});

test("a malicious title/description shows as text", () => {
  const { container } = renderCard({ card: { ...card, title: '<img src=x onerror="alert(1)">', description: "<b>bold</b>" } });
  expect(container.querySelector("img[src='x']")).toBeNull();
  expect(container.querySelector(".item-desc b")).toBeNull();
  screen.getByText('<img src=x onerror="alert(1)">');
});

test("CheckedItemCard: invalid card → fallback", () => {
  const { container } = render(
    <CheckedItemCard
      raw={{ id: 12, title: 5 }}
      fallback={<span data-fallback="12" />}
      renderRef={() => null}
      renderPath={(_k, p) => p}
    />,
  );
  expect(container.querySelector("[data-fallback]")).not.toBeNull();
  expect(container.querySelector(".item-card")).toBeNull();
});

test("the project root as iteration isn't shown as Sprint when sprint is missing", () => {
  const { container } = renderCard({ card: { ...card, iterationPath: "P", missing: ["sprint"] } });
  const grid = container.querySelector(".item-grid") as HTMLElement;
  expect(within(grid).queryByText(t("item.sprint"))).toBeNull();
  screen.getByText("Missing: sprint");
});

test("description, acceptance criteria and repro steps as their own headed sections, each with its own Show more", () => {
  const long = "Line one\nLine two\nLine three\nLine four";
  const { container } = renderCard({
    card: { ...card, description: "Short", descriptionTruncated: false, acceptanceCriteria: `• ${long}`, acceptanceCriteriaTruncated: false, reproSteps: "Open\nClick", reproStepsTruncated: true },
  });
  const sections = [...container.querySelectorAll(".item-text")] as HTMLElement[];
  expect(sections.map((e) => e.querySelector(".item-text-label")?.textContent)).toEqual(["Description", "Acceptance criteria", "Repro steps"]);
  expect(sections[0].querySelector(".item-desc")?.textContent).toBe("Short");
  expect(sections[1].querySelector(".item-desc")?.textContent).toBe(`• ${long}`);
  expect(sections[2].querySelector(".item-desc")?.textContent).toBe("Open\nClick…");
  // Short description: no Show more. AC (many lines) and repro steps (truncated) expand separately.
  expect(within(sections[0]).queryByRole("button")).toBeNull();
  fireEvent.click(within(sections[1]).getByRole("button", { name: t("item.more") }));
  expect(sections[1].querySelector(".item-desc")?.classList.contains("is-clamped")).toBe(false);
  expect(sections[2].querySelector(".item-desc")?.classList.contains("is-clamped")).toBe(true);
});

test("an older card without AC and repro steps only shows the description", () => {
  const { container } = renderCard();
  expect([...container.querySelectorAll(".item-text-label")].map((e) => e.textContent)).toEqual(["Description"]);
});

test("malicious AC shows as text", () => {
  const { container } = renderCard({ card: { ...card, acceptanceCriteria: '<img src=x onerror="alert(1)">' } });
  expect(container.querySelector("img[src='x']")).toBeNull();
  screen.getByText('<img src=x onerror="alert(1)">');
});

test("a test case card offers Test steps (the dialog) instead of breaking down; other types don't", () => {
  const onTestSteps = vi.fn();
  renderCard({ card: { ...card, type: "Test Case" }, onTestSteps });
  expect(screen.queryByRole("button", { name: "Break down work item" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Test steps" }));
  expect(onTestSteps).toHaveBeenCalledWith(12);
  cleanup();
  renderCard({ onTestSteps });
  expect(screen.queryByRole("button", { name: "Test steps" })).toBeNull();
});

test("the state dot only uses a validated hex color, and only the state's own entry", () => {
  const appearance = (states: Record<string, string>) => ({ name: "User Story", color: "009CCC", iconDataUri: null, states });
  const dot = (c: Element) => c.querySelector<HTMLElement>(".item-state-dot");
  let c = renderCard({ appearance: appearance({ Active: "#00ff00" }) }).container;
  expect(dot(c)?.style.background).toBeTruthy();
  cleanup();
  c = renderCard({ appearance: appearance({ Active: "red; background-image: url(https://x)" }) }).container;
  expect(dot(c)).toBeNull();
  cleanup();
  c = renderCard({ card: { ...card, state: "constructor" }, appearance: appearance({}) }).container;
  expect(dot(c)).toBeNull();
});
