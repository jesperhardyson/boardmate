import { test, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/preact";
import { ProjectPicker } from "./ProjectPicker";
import type { AdoProject } from "../api/projects-client";

const projects: AdoProject[] = [
  { id: "id-1", name: "My Project" },
  { id: "id-2", name: "Demo project" },
];

test("lists all projects with checkboxes, checked per selectedIds", () => {
  render(<ProjectPicker scopeWord="organization" projects={projects} selectedIds={["id-2"]} onChange={vi.fn()} />);
  const checkboxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
  expect(checkboxes).toHaveLength(2);
  const mine = screen.getByLabelText("My Project") as HTMLInputElement;
  const demo = screen.getByLabelText("Demo project") as HTMLInputElement;
  expect(mine.checked).toBe(false);
  expect(demo.checked).toBe(true);
});

test("checking a project adds its ID in onChange", () => {
  const onChange = vi.fn();
  render(<ProjectPicker scopeWord="organization" projects={projects} selectedIds={[]} onChange={onChange} />);
  fireEvent.click(screen.getByLabelText("My Project"));
  expect(onChange).toHaveBeenCalledWith(["id-1"]);
});

test("unchecking a project removes its ID from onChange", () => {
  const onChange = vi.fn();
  render(<ProjectPicker scopeWord="organization" projects={projects} selectedIds={["id-1", "id-2"]} onChange={onChange} />);
  fireEvent.click(screen.getByLabelText("My Project"));
  expect(onChange).toHaveBeenCalledWith(["id-2"]);
});

test("the search box filters the project list by name", () => {
  render(<ProjectPicker scopeWord="organization" projects={projects} selectedIds={[]} onChange={vi.fn()} />);
  fireEvent.input(screen.getByLabelText("Search projects"), { target: { value: "demo" } });
  expect(screen.queryByLabelText("My Project")).toBeNull();
  screen.getByLabelText("Demo project");
});

test("an empty project list shows a clear message", () => {
  render(<ProjectPicker scopeWord="organization" projects={[]} selectedIds={[]} onChange={vi.fn()} />);
  screen.getByText(/no projects/i);
});

test("Select all and Clear selection apply to the projects visible after the search", () => {
  const onChange = vi.fn();
  const three = [...projects, { id: "id-3", name: "Demo two" }];
  render(<ProjectPicker scopeWord="organization" projects={three} selectedIds={["id-1"]} onChange={onChange} />);
  fireEvent.input(screen.getByLabelText("Search projects"), { target: { value: "demo" } });
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(onChange).toHaveBeenLastCalledWith(["id-1", "id-2", "id-3"]);
  fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
  expect(onChange).toHaveBeenLastCalledWith(["id-1"]);
});

test("each project has a short line about what's turned on, tied to the checkbox"
, () => {
  render(<ProjectPicker scopeWord="organization" projects={projects} selectedIds={[]} onChange={vi.fn()} summaryFor={(id) => (id === "id-1" ? "Insights · Wiki" : undefined)} />);
  const box = screen.getByLabelText("My Project");
  const desc = document.getElementById(box.getAttribute("aria-describedby")!);
  expect(desc?.textContent).toBe("Insights · Wiki");
  expect(screen.getByLabelText("Demo project").getAttribute("aria-describedby")).toBeNull();
});

test("search matches regardless of the browser locale (Turkish: 'I' must not lowercase to dotless 'ı')", () => {
  // Emulate a Turkish default locale for locale-less toLocaleLowerCase()/toLocaleUpperCase().
  const lower = String.prototype.toLocaleLowerCase;
  const upper = String.prototype.toLocaleUpperCase;
  vi.spyOn(String.prototype, "toLocaleLowerCase").mockImplementation(function (this: string, locales?: Intl.LocalesArgument) {
    return lower.call(this, locales ?? "tr");
  });
  vi.spyOn(String.prototype, "toLocaleUpperCase").mockImplementation(function (this: string, locales?: Intl.LocalesArgument) {
    return upper.call(this, locales ?? "tr");
  });
  try {
    render(<ProjectPicker scopeWord="organization" projects={[{ id: "id-3", name: "Issue Tracker" }, ...projects]} selectedIds={[]} onChange={vi.fn()} />);
    fireEvent.input(screen.getByLabelText("Search projects"), { target: { value: "issue" } });
    screen.getByLabelText("Issue Tracker");
    expect(screen.queryByLabelText("My Project")).toBeNull();
  } finally {
    vi.restoreAllMocks();
  }
});

test("with no projects the note names the page's scope (collection on Server)", () => {
  render(<ProjectPicker scopeWord="collection" projects={[]} selectedIds={[]} onChange={vi.fn()} />);
  screen.getByText("No projects found in the collection.");
});
