import { test, expect } from "vitest";
import { render, screen, within } from "@testing-library/preact";
import { ProjectOverview } from "./ProjectOverview";
import { buildOverview } from "./org-overview";

const overview = buildOverview(
  [
    { id: "p1", name: "Tailspin" },
    { id: "p2", name: "Finance" },
    { id: "p3", name: "Archive" },
  ],
  [
    { id: "project:p2", projectEnabled: true },
    { id: "childgen:p1", pairs: [{}, {}, {}] },
    { id: "insights:p3", enabled: "wrong shape" },
  ],
  [{ id: "tmpl:p1:a" }],
);

test("one row per project with a link in a new tab; On follows the draft's scope", () => {
  render(<ProjectOverview scopeWord="organization" overview={overview} scope={{ mode: "selected", projects: ["p1"] }} projectLink={(n) => `https://ado/${n}/_settings/x`} />);
  const table = screen.getByRole("table", { name: "Project overview" });
  const headers = within(table).getAllByRole("columnheader").map((h) => h.textContent);
  expect(headers).toEqual(["Project", "Turned on", "Insights", "Break down", "Sources", "Templates"]);
  const link = within(table).getByRole("link", { name: /Tailspin/ });
  expect(link.getAttribute("href")).toBe("https://ado/Tailspin/_settings/x");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
  const rows = within(table).getAllByRole("row").slice(1).map((r) => [...r.querySelectorAll("th,td")].map((c) => c.textContent?.replace(/\s*↗.*$/, "")));
  expect(rows).toEqual([
    ["Tailspin", "By the organization", "On", "3 breakdowns", "Wiki", "1 from project"],
    ["Finance", "By the project", "On", "—", "Wiki", "—"],
    ["Archive", "—", "Couldn't read", "—", "—", "—"],
  ]);
});

test("without an ADO address the name is text; loading, error and cap", () => {
  const { unmount } = render(<ProjectOverview scopeWord="organization" overview={overview} scope={{ mode: "off", projects: [] }} projectLink={() => undefined} />);
  expect(screen.queryByRole("link")).toBeNull();
  unmount();
  const r2 = render(<ProjectOverview scopeWord="organization" overview={undefined} scope={{ mode: "off", projects: [] }} projectLink={() => undefined} />);
  screen.getByRole("status");
  r2.unmount();
  const r3 = render(<ProjectOverview scopeWord="organization" overview={null} error="denied" scope={{ mode: "off", projects: [] }} projectLink={() => undefined} />);
  screen.getByText("Couldn't read the project settings: denied");
  r3.unmount();
  render(<ProjectOverview scopeWord="organization" overview={{ ...overview, total: 250 }} scope={{ mode: "off", projects: [] }} projectLink={() => undefined} />);
  screen.getByText("Showing the first 3 of 250 projects."
);
});

test("on Server the overview says collection: the intro, On by the collection and an empty list", () => {
  const r = render(<ProjectOverview scopeWord="collection" overview={overview} scope={{ mode: "selected", projects: ["p1"] }} projectLink={() => undefined} />);
  screen.getByText(/^Turned on: by the collection \(Which projects\)/);
  within(screen.getByRole("table", { name: "Project overview" })).getByText("By the collection");
  expect(screen.queryByText(/organization/)).toBeNull();
  r.unmount();
  render(<ProjectOverview scopeWord="collection" overview={{ ...overview, rows: [], total: 0 }} scope={{ mode: "off", projects: [] }} projectLink={() => undefined} />);
  screen.getByText("No projects found in the collection.");
});
