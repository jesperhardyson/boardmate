import { test, expect } from "vitest";
import { render, screen } from "@testing-library/preact";
import { SectionSkeleton } from "./SectionSkeleton";
import { lazyPanel } from "../settings/lazy-panel";
import { t } from "../i18n/en-settings";

test("a section that is loading shows shimmering skeleton rows, and screen readers hear what's loading", () => {
  const { container } = render(<SectionSkeleton label="Loading the field roles…" />);
  const status = screen.getByRole("status");
  expect(status.classList.contains("run-skeleton")).toBe(true);
  expect(status.textContent).toBe("Loading the field roles…");
  expect(container.querySelectorAll(".run-skeleton > span[aria-hidden='true']")).toHaveLength(4);
});

test("a settings section's chunk shows the skeleton while it loads", () => {
  const Panel = lazyPanel(() => new Promise<never>(() => {}));
  render(<Panel />);
  expect(screen.getByRole("status").classList.contains("run-skeleton")).toBe(true);
  screen.getByText(t("panel.loading"));
});
