import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import { DEFAULT_DOC_CAPABILITIES } from "@boardmate/shared";
import { DEFAULT_INSIGHTS_SETTINGS } from "@boardmate/shared/src/insights";
import { DEFAULT_CODE_SETTINGS } from "@boardmate/shared/src/code-settings";
import { InsightsPanel } from "./InsightsPanel";
import { GeneratorPanel } from "./GeneratorPanel";
import { SourcesPanel } from "./SourcesPanel";
import { FieldRolesPanel } from "./FieldRolesPanel";
import type { FieldRoleRow } from "../api/field-roles-client";

const choose = (el: HTMLElement, value: string) => {
  (el as HTMLSelectElement).value = value;
  fireEvent(el, new Event("change", { bubbles: true }));
};

// --- Insights ---

test("Insights: on/off, the checks in two columns and the types as chips; all selected is saved as null", () => {
  const onChange = vi.fn();
  render(<InsightsPanel value={{ ...DEFAULT_INSIGHTS_SETTINGS, types: null }} onChange={onChange} types={["Bug", "Task"]} colors={{}} />);
  screen.getByRole("group", { name: /Rule checks/ });
  screen.getByRole("group", { name: /AI checks/ });
  const bug = screen.getByRole("button", { name: /Bug/ });
  expect(bug.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(bug);
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ types: ["Task"] }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Insights is on for the project" }));
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
});

test("Insights: one more selected type that makes all selected is saved as null; types that couldn't be read give a notice", () => {
  const onChange = vi.fn();
  const { unmount } = render(<InsightsPanel value={{ ...DEFAULT_INSIGHTS_SETTINGS, types: ["Bug"] }} onChange={onChange} types={["Bug", "Task"]} colors={{}} />);
  fireEvent.click(screen.getByRole("button", { name: /Task/ }));
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ types: null }));
  unmount();
  render(<InsightsPanel value={DEFAULT_INSIGHTS_SETTINGS} onChange={vi.fn()} types={null} colors={{}} />);
  screen.getByText(/so Insights applies to all types/);
});

// --- Break down work item ---

const pairs = [
  { parentType: "Feature", childType: "User Story", relation: "parent-child" as const },
  { parentType: "User Story", childType: "Task", relation: "parent-child" as const },
  { parentType: "User Story", childType: "Test Case", relation: "tests" as const },
];

test("Break down: one row per parent type, the child types as toggle pills with the relation; Turn all on/off and the two settings cards", () => {
  const onChange = vi.fn();
  const value = { pairs: [pairs[1]!], maxSuggestions: 10, inheritPaths: true };
  render(<GeneratorPanel value={value} onChange={onChange} discovered={pairs} colors={{}} />);
  screen.getByText(/Pick what each type can be broken down into/);
  const story = screen.getByRole("group", { name: "User Story" });
  screen.getByRole("group", { name: "Feature" });
  // The pills are real buttons with aria-pressed; the relation is part of the name ("child" / "tested by", T10).
  const task = within(story).getByRole("button", { name: /Task child/ });
  expect(task.getAttribute("aria-pressed")).toBe("true");
  const tests = within(story).getByRole("button", { name: /Test Case tested by/ });
  expect(tests.getAttribute("aria-pressed")).toBe("false");
  expect(screen.queryByText("test cases")).toBeNull();
  expect(screen.queryByRole("checkbox", { name: /Test Case/ })).toBeNull();
  fireEvent.click(tests);
  expect(onChange).toHaveBeenLastCalledWith({ ...value, pairs: [pairs[1], pairs[2]] });
  fireEvent.click(task);
  expect(onChange).toHaveBeenLastCalledWith({ ...value, pairs: [] });
  fireEvent.click(screen.getByRole("button", { name: "Turn all on" }));
  expect(onChange).toHaveBeenLastCalledWith({ ...value, pairs });
  fireEvent.click(screen.getByRole("button", { name: "Turn all off" }));
  expect(onChange).toHaveBeenLastCalledWith({ ...value, pairs: [] });
  const max = screen.getByLabelText("Suggestions per run") as HTMLSelectElement;
  expect(max.closest(".ps-setting")).not.toBeNull();
  expect(max.value).toBe("10");
  expect([...max.options].map((o) => o.value)).toEqual(["3", "5", "8", "10"]);
  choose(max, "5");
  expect(onChange).toHaveBeenLastCalledWith({ ...value, maxSuggestions: 5 });
  const inherit = screen.getByRole("checkbox", { name: /Inherit area and sprint/ });
  expect(inherit.closest(".ps-setting")).not.toBeNull();
  screen.getByText(/Off: children go to the project's root area/);
  fireEvent.click(inherit);
  expect(onChange).toHaveBeenLastCalledWith({ ...value, inheritPaths: false });
});

test("Break down: explains concretely why a type is missing (hidden level, bugs as tasks) and that changes show within a few minutes", () => {
  const value = { pairs: [], maxSuggestions: 8, inheritPaths: true };
  const backlog = { hidden: [{ level: "Epics", types: ["Epic"] }], bugsBehavior: "asTasks", bugTypes: ["Bug"] };
  const { unmount } = render(<GeneratorPanel value={value} onChange={vi.fn()} discovered={pairs} colors={{}} backlog={backlog} />);
  screen.getByText("Epic isn't shown: the Epics level is hidden in the team's backlog settings.");
  screen.getByText("Bugs are managed with tasks in the project, so Bug can't be broken down.");
  screen.getByText(/changes to the team's settings show up here within a few minutes/);
  // The explanations sit in one info box, not as loose text.
  const note = screen.getByText(/^Epic isn't shown/).closest(".ps-info") as HTMLElement;
  within(note).getByText(/^Bugs are managed with tasks/);
  within(note).getByText(/show up here within a few minutes/);
  unmount();

  // Bugs off the backlog; invalid or unknown parts are ignored.
  const { unmount: u2 } = render(
    <GeneratorPanel
      value={value}
      onChange={vi.fn()}
      discovered={pairs}
      colors={{}}
      backlog={{ hidden: [{ level: 5, types: "Epic" }, { level: "Requirements", types: [] }], bugsBehavior: "off", bugTypes: ["Bug", 3] }}
    />,
  );
  screen.getByText("Bugs aren't shown on the team's backlog, so Bug isn't among the pairs.");
  expect(screen.queryByText(/isn't shown: the/)).toBeNull();
  u2();

  // Bugs as requirements, or no response (it couldn't be read): only the general line.
  render(<GeneratorPanel value={value} onChange={vi.fn()} discovered={pairs} colors={{}} backlog={{ hidden: [], bugsBehavior: "asRequirements", bugTypes: ["Bug"] }} />);
  expect(screen.queryByText(/^Bugs/)).toBeNull();
  screen.getByText(/show up here within a few minutes/);
});

// --- Sources ---

test("Sources: toggles, status, Found in the project and code; a source that's off shows Off", async () => {
  const onCaps = vi.fn();
  render(
    <SourcesPanel
      caps={{ ...DEFAULT_DOC_CAPABILITIES }}
      onCaps={onCaps}
      code={{ ...DEFAULT_CODE_SETTINGS }}
      onCode={vi.fn()}
      status={{ wiki: "active", repoDocs: "pending-approval", adoDocs: "active" }}
      loadRepos={async () => []}
      loadFound={async () => ({
        wikis: [{ name: "P.wiki", kind: "project", pages: 24 }, { name: "web", kind: "code", path: "/docs", pages: 1 }],
        repos: [{ name: "api", mdFiles: 5 }, { name: "infra", mdFiles: 0 }],
        moreRepos: 2,
      })}
    />,
  );
  const wiki = screen.getByRole("switch", { name: "Wiki" });
  expect(wiki.getAttribute("aria-checked")).toBe("true");
  const repoDocs = screen.getByRole("switch", { name: "Repo docs" });
  expect(repoDocs.getAttribute("aria-checked")).toBe("false");
  // The status pill: On for an active source that's on, Off for one that's off.
  const card = (el: HTMLElement) => el.closest(".ps-source") as HTMLElement;
  expect(within(card(wiki)).getByText("On").className).toContain("ps-pill is-ok");
  expect(within(card(repoDocs)).getByText("Off").className).toContain("ps-pill is-neutral");
  await screen.findByText("project wiki · 24 pages");
  screen.getByText("code wiki · /docs · 1 page");
  // Repo docs is off: what's in the repos isn't listed (one "Found in the project" box, the wiki's).
  expect(screen.queryByText("5 .md files")).toBeNull();
  expect(screen.getAllByText("Found in the project")).toHaveLength(1);
  // The note about what's sent sits in an info box at the bottom.
  expect(screen.getByText(/Everything that's read is sent to the AI model/).closest(".ps-info")).not.toBeNull();
  fireEvent.click(wiki);
  expect(onCaps).toHaveBeenCalledWith({ ...DEFAULT_DOC_CAPABILITIES, wiki: false });
});

test("Sources: a source waiting for approval says so with the attention tone and the hint", () => {
  render(
    <SourcesPanel
      caps={{ ...DEFAULT_DOC_CAPABILITIES, repoDocs: true }}
      onCaps={vi.fn()}
      code={{ ...DEFAULT_CODE_SETTINGS }}
      onCode={vi.fn()}
      status={{ wiki: "basic-search", repoDocs: "pending-approval", adoDocs: "unavailable" }}
      loadRepos={async () => []}
      loadFound={async () => null}
    />,
  );
  const repo = screen.getByRole("switch", { name: "Repo docs" }).closest(".ps-source") as HTMLElement;
  expect(within(repo).getByText("Pending approval").className).toContain("is-attention");
  within(repo).getByText(/An administrator needs to approve/);
  const wiki = screen.getByRole("switch", { name: "Wiki" }).closest(".ps-source") as HTMLElement;
  within(wiki).getByText(/search is more basic/);
});

test("Sources: no Azure DevOps help switch (it needs a prebuilt index, which can't run in the browser)", () => {
  render(
    <SourcesPanel
      caps={{ ...DEFAULT_DOC_CAPABILITIES }}
      onCaps={vi.fn()}
      code={{ ...DEFAULT_CODE_SETTINGS }}
      onCode={vi.fn()}
      status={{ wiki: "active", repoDocs: "active", adoDocs: "unavailable" }}
      loadRepos={async () => []}
      loadFound={async () => null}
    />,
  );
  expect(screen.getAllByRole("switch").map((s) => s.getAttribute("aria-label") ?? s.textContent)).not.toContain("Azure DevOps help");
  expect(screen.queryByText(/Azure DevOps help/)).toBeNull();
});

test("Sources: Repo docs on lists the repos' .md files", async () => {
  render(
    <SourcesPanel
      caps={{ ...DEFAULT_DOC_CAPABILITIES, repoDocs: true }}
      onCaps={vi.fn()}
      code={{ ...DEFAULT_CODE_SETTINGS }}
      onCode={vi.fn()}
      status={{ wiki: "active", repoDocs: "active", adoDocs: "active" }}
      loadRepos={async () => []}
      loadFound={async () => ({ wikis: [], repos: [{ name: "api", mdFiles: 5 }, { name: "infra", mdFiles: 0 }], moreRepos: 2 })}
    />,
  );
  await screen.findByText("5 .md files");
  screen.getByText("no .md files");
  screen.getByText("+ 2 more repos");
});

test("Sources: Wiki on without any wiki in the project says so instead of On", async () => {
  render(
    <SourcesPanel
      caps={{ ...DEFAULT_DOC_CAPABILITIES }}
      onCaps={vi.fn()}
      code={{ ...DEFAULT_CODE_SETTINGS }}
      onCode={vi.fn()}
      status={{ wiki: "active", repoDocs: "active", adoDocs: "active" }}
      loadRepos={async () => []}
      loadFound={async () => ({ wikis: [], repos: [], moreRepos: 0 })}
    />,
  );
  const wikiRow = screen.getByRole("switch", { name: "Wiki" }).closest(".ps-source") as HTMLElement;
  expect((await within(wikiRow).findByText("On · no wiki yet")).className).toContain("ps-pill is-ok");
  expect(within(wikiRow).queryByText("On")).toBeNull();
});

test("Sources: a list that can't be read gives one line; code: Repos the assistant may read with a checkbox per repo, diff off by default", async () => {
  const onCode = vi.fn();
  render(
    <SourcesPanel
      caps={{ ...DEFAULT_DOC_CAPABILITIES, repoDocs: true }}
      onCaps={vi.fn()}
      code={{ ...DEFAULT_CODE_SETTINGS, enabled: true, repos: ["r1", "gone"] }}
      onCode={onCode}
      status={null}
      loadRepos={async () => [{ id: "r1", name: "web" }, { id: "r2", name: "api" }]}
      loadFound={async () => null}
    />,
  );
  await waitFor(() => expect(screen.getAllByText("Couldn't read the list right now.").length).toBe(2));
  const repos = screen.getByRole("group", { name: "Repos the assistant may read" });
  const web = await within(repos).findByRole("checkbox", { name: "web" });
  expect((web as HTMLInputElement).checked).toBe(true);
  expect((within(repos).getByRole("checkbox", { name: "api" }) as HTMLInputElement).checked).toBe(false);
  // A saved repo that no longer exists is still listed, so it can be removed.
  within(repos).getByRole("checkbox", { name: "gone (no longer exists)" });
  fireEvent.click(within(repos).getByRole("checkbox", { name: "api" }));
  expect(onCode).toHaveBeenLastCalledWith(expect.objectContaining({ repos: ["r1", "gone", "r2"] }));
  fireEvent.click(web);
  expect(onCode).toHaveBeenLastCalledWith(expect.objectContaining({ repos: ["gone"] }));
  fireEvent.click(within(repos).getByRole("radio", { name: "All repos in the project" }));
  expect(onCode).toHaveBeenLastCalledWith(expect.objectContaining({ repos: "all" }));
  expect((screen.getByRole("checkbox", { name: /Changes in a pull request/ }) as HTMLInputElement).checked).toBe(false);
});

test("Sources: all three sources are the same card; code's details only while it's on", () => {
  const { rerender } = render(
    <SourcesPanel caps={{ ...DEFAULT_DOC_CAPABILITIES }} onCaps={vi.fn()} code={{ ...DEFAULT_CODE_SETTINGS }} onCode={vi.fn()} status={null} loadRepos={async () => []} loadFound={async () => null} />,
  );
  const code = screen.getByRole("switch", { name: "Code and pull requests" });
  const wiki = screen.getByRole("switch", { name: "Wiki" });
  expect(code.closest(".ps-subcard")).toBeNull();
  expect(code.closest(".ps-source")?.className).toBe(wiki.closest(".ps-source")?.className);
  expect(document.querySelectorAll(".ps-source")).toHaveLength(3);
  expect(within(code.closest(".ps-source") as HTMLElement).getByText("Off").className).toContain("ps-pill");
  expect(screen.queryByRole("group", { name: "Repos the assistant may read" })).toBeNull();
  rerender(
    <SourcesPanel caps={{ ...DEFAULT_DOC_CAPABILITIES }} onCaps={vi.fn()} code={{ ...DEFAULT_CODE_SETTINGS, enabled: true }} onCode={vi.fn()} status={null} loadRepos={async () => []} loadFound={async () => null} />,
  );
  within(code.closest(".ps-source") as HTMLElement).getByRole("group", { name: "Repos the assistant may read" });
});

test("Sources: code settings that couldn't be read show the error", () => {
  render(<SourcesPanel caps={{ ...DEFAULT_DOC_CAPABILITIES }} onCaps={vi.fn()} code={null} onCode={vi.fn()} status={null} loadRepos={async () => []} loadFound={async () => null} />);
  screen.getByRole("alert");
});

// --- Fields and roles ---

const empty = { current: null, suggested: null, candidates: [] };
const rows: FieldRoleRow[] = [
  {
    type: "Bug",
    roles: {
      description: { current: { ref: "System.Description", source: "standard" }, suggested: { ref: "System.Description", source: "standard" }, candidates: [{ ref: "System.Description", name: "Description" }] },
      acceptance: empty,
      repro: { current: null, suggested: null, candidates: [{ ref: "Microsoft.VSTS.TCM.ReproSteps", name: "Repro Steps" }] },
      priority: empty,
      size: empty,
    },
  },
];

test("Fields and roles: a card per type with its roles; '—' when the type lacks the field; custom choice and Reset", () => {
  const onChange = vi.fn();
  render(<FieldRolesPanel rows={rows} mapping={{ Bug: { description: null } }} onChange={onChange} colors={{}} />);
  expect(screen.queryByRole("table")).toBeNull();
  const card = screen.getByRole("group", { name: "Bug" });
  within(card).getByRole("heading", { name: "Bug" });
  within(card).getByText("Acceptance criteria");
  within(card).getByText("Customized");
  expect(within(card).getAllByText("—").length).toBeGreaterThan(0);
  const own = screen.getByRole("button", { name: /Description for Bug: None \(custom choice\)/ });
  fireEvent.click(own);
  const select = screen.getByRole("combobox", { name: /Description for Bug/ });
  expect(document.activeElement).toBe(select);
  choose(select, "");
  expect(onChange).toHaveBeenLastCalledWith({});
  fireEvent.click(screen.getByRole("button", { name: "Reset Bug to the suggestions" }));
  expect(onChange).toHaveBeenLastCalledWith({});
});

test("Fields and roles: ADO's hidden types (Code Review, Test Plan …) only under Show all types", () => {
  const hiddenRow = (type: string): FieldRoleRow => ({ ...rows[0]!, type, hidden: true });
  render(<FieldRolesPanel rows={[...rows, hiddenRow("Code Review Request"), hiddenRow("Test Plan")]} mapping={{}} onChange={vi.fn()} colors={{}} />);
  screen.getByRole("group", { name: "Bug" });
  within(screen.getByRole("group", { name: "Bug" })).getByText("Suggested");
  expect(screen.queryByRole("group", { name: "Test Plan" })).toBeNull();
  const toggle = screen.getByRole("button", { name: "Show all types (2 hidden)" });
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(toggle);
  screen.getByRole("group", { name: "Test Plan" });
  screen.getByRole("group", { name: "Code Review Request" });
  expect(screen.getByRole("button", { name: "Show all types (2 hidden)" }).getAttribute("aria-pressed")).toBe("true");
});

test("Fields and roles: without hidden types there is no Show all types", () => {
  render(<FieldRolesPanel rows={rows} mapping={{}} onChange={vi.fn()} colors={{}} />);
  expect(screen.queryByRole("button", { name: /Show all types/ })).toBeNull();
});

test("Fields and roles: loading and load error", () => {
  const { unmount } = render(<FieldRolesPanel rows={undefined} mapping={{}} onChange={vi.fn()} colors={{}} />);
  screen.getByText(/Loading the project's fields/);
  unmount();
  render(<FieldRolesPanel rows={null} mapping={{}} onChange={vi.fn()} colors={{}} />);
  screen.getByText(/Couldn't read the project's fields/);
});
