import { test, expect } from "vitest";
import { render, screen, within } from "@testing-library/preact";
import { EnvironmentCard } from "./EnvironmentCard";
import type { EnvironmentReport } from "./environment-check";

const SERVER = { kind: "server", name: "DefaultCollection" } as const;
const SERVICES = { kind: "services", name: "contoso" } as const;
const ALL_OK: EnvironmentReport = { reach: { state: "ok" }, search: { state: "ok" }, analytics: { state: "ok" } };

const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

test("Server: the heading names the collection; missing and couldn't-be-checked rows say what it means", () => {
  const report: EnvironmentReport = {
    reach: { state: "ok" },
    search: { state: "missing" },
    analytics: { state: "unknown", reason: "notAllowed" },
  };
  render(<EnvironmentCard environment={SERVER} report={report} />);
  screen.getByRole("heading", { name: "Azure DevOps Server · collection DefaultCollection" });
  within(row("Collection reachable")).getByText("✓");
  within(row("Search")).getByText("Missing");
  within(row("Search")).getByText("Code search needs the Search extension; wiki and work item search still work.");
  within(row("Analytics")).getByText("Couldn't be checked");
  within(row("Analytics")).getByText("You may not have permission to check this.");
  expect(screen.queryByText("Everything Boardmate needs is available")).toBeNull();
});

test("every row ok: the card collapses to the heading and one line", () => {
  render(<EnvironmentCard environment={SERVER} report={ALL_OK} />);
  screen.getByRole("heading", { name: "Azure DevOps Server · collection DefaultCollection" });
  screen.getByText("Everything Boardmate needs is available");
  expect(screen.queryByText("Collection reachable")).toBeNull();
});

test("Services: the heading names the organization and the first row is Organization reachable", () => {
  const report: EnvironmentReport = {
    reach: { state: "unknown", reason: "network" },
    search: { state: "unknown", reason: "notChecked" },
    analytics: { state: "unknown", reason: "notChecked" },
  };
  render(<EnvironmentCard environment={SERVICES} report={report} />);
  screen.getByRole("heading", { name: "Azure DevOps Services · organization contoso" });
  within(row("Organization reachable")).getByText("Couldn't reach it.");
  within(row("Search")).getByText("Not checked because the organization couldn't be reached.");
});

test("Analytics with an unsupported OData version and an unexpected status get their own sentences", () => {
  const report: EnvironmentReport = {
    reach: { state: "ok" },
    search: { state: "unknown", reason: "status", status: 500 },
    analytics: { state: "missing", reason: "unsupportedVersion" },
  };
  render(<EnvironmentCard environment={SERVER} report={report} />);
  within(row("Search")).getByText("Azure DevOps answered with an error (500).");
  within(row("Analytics")).getByText("This server's Analytics doesn't support the OData version Boardmate uses.");
});

test("while loading, every row shows a spinner; an unreadable host name leaves the name out", () => {
  render(<EnvironmentCard environment={{ kind: "server", name: "" }} report={undefined} />);
  screen.getByRole("heading", { name: "Azure DevOps Server" });
  for (const name of ["Collection reachable", "Search", "Analytics"]) within(row(name)).getByRole("status", { name: "Checking …" });
});
