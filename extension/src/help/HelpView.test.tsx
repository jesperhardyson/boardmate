import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { HelpView } from "./HelpView";

function setup(props: Partial<Parameters<typeof HelpView>[0]> = {}) {
  const onOpenView = vi.fn();
  render(<HelpView onOpenView={onOpenView} {...props} />);
  return { onOpenView, search: screen.getByRole("searchbox", { name: "Search help" }) as HTMLInputElement };
}

function type(input: HTMLInputElement, value: string) {
  fireEvent.input(input, { target: { value } });
}

test("shows the three places, the side column and the version", () => {
  setup({ version: "1.2.3" });
  for (const name of [
    "Help",
    "In this hub",
    "On a work item",
    "On boards and backlogs",
    "Stuck?",
    "Documentation",
    "Still need help?",
    "About Boardmate",
  ]) {
    expect(screen.getByRole("heading", { name })).toBeTruthy();
  }
  expect(screen.getByText("Version 1.2.3")).toBeTruthy();
});

test("a hub row's arrow opens that view and is named for screen readers", () => {
  const { onOpenView } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Open Project context" }));
  expect(onOpenView).toHaveBeenCalledWith("context");
});

test("guide links open in a new tab and say so", () => {
  setup();
  const link = screen.getByRole("link", { name: "Insights guide (opens in a new tab)" });
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  expect(link.getAttribute("href")).toBe("https://boardmate.hardyson.se/docs/guides/insights/");
});

test("typing filters the page and reports the count", async () => {
  const { search } = setup({ version: "1.2.3" });
  type(search, "changes");
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("2 results for “changes”"));
  expect(screen.getByText("Chat")).toBeTruthy();
  expect(screen.queryByText("Project context")).toBeNull();
  expect(screen.queryByRole("heading", { name: "About Boardmate" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Documentation" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Stuck?" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Still need help?" })).toBeTruthy();
});

test("one result is singular", async () => {
  const { search } = setup();
  type(search, "instructions");
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("1 result for “instructions”"));
});

test("no matches show the way onward", async () => {
  const { search, onOpenView } = setup();
  type(search, "sprint velocity");
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("No results for “sprint velocity”"));
  expect(screen.getByRole("heading", { name: "Nothing on this page matches" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Browse the documentation (opens in a new tab)" })).toBeTruthy();
  for (const name of ["Getting started", "Frequently asked questions", "Data and permissions"]) {
    expect(screen.getByRole("link", { name: `${name} (opens in a new tab)` })).toBeTruthy();
  }
  expect(screen.queryByRole("heading", { name: "Stuck?" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Ask in Chat" }));
  expect(onOpenView).toHaveBeenCalledWith("chat");
});

test("the clear button empties the search and returns focus to the field", async () => {
  const { search } = setup();
  expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  type(search, "changes");
  fireEvent.click(await screen.findByRole("button", { name: "Clear search" }));
  await waitFor(() => expect(search.value).toBe(""));
  expect(document.activeElement).toBe(search);
  expect(screen.getByText("Project context")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("");
});

test("Escape empties the search and keeps focus in the field", async () => {
  const { search } = setup();
  type(search, "changes");
  await screen.findByRole("button", { name: "Clear search" });
  fireEvent.keyDown(search, { key: "Escape" });
  await waitFor(() => expect(search.value).toBe(""));
  expect(document.activeElement).toBe(search);
});

test("without a version or source URL, neither is shown", () => {
  setup({ sourceCodeUrl: "" });
  expect(screen.queryByText(/Version/)).toBeNull();
  expect(screen.queryByRole("link", { name: /GitHub/ })).toBeNull();
  expect(screen.getByRole("link", { name: "Changelog (opens in a new tab)" })).toBeTruthy();
});

test("by default the source link points to the public repository", () => {
  setup();
  const link = screen.getByRole("link", { name: "Source code on GitHub (opens in a new tab)" });
  expect(link.getAttribute("href")).toBe("https://github.com/jesperhardyson/boardmate");
});

test("with a source URL the GitHub link appears", () => {
  setup({ sourceCodeUrl: "https://example.test/repo" });
  const link = screen.getByRole("link", { name: "Source code on GitHub (opens in a new tab)" });
  expect(link.getAttribute("href")).toBe("https://example.test/repo");
});

test("Send feedback calls onFeedback", () => {
  const onFeedback = vi.fn();
  setup({ onFeedback });
  fireEvent.click(screen.getByRole("button", { name: "Send feedback" }));
  expect(onFeedback).toHaveBeenCalledOnce();
});

test("without onFeedback the button is hidden and the email stays", () => {
  setup();
  expect(screen.queryByRole("button", { name: "Send feedback" })).toBeNull();
  expect(screen.getByRole("link", { name: "support@hardyson.se" }).getAttribute("href")).toBe("mailto:support@hardyson.se");
});

test("searching for something in the side column finds it instead of denying it", async () => {
  const { search } = setup({ version: "1.2.3", onFeedback: vi.fn() });
  type(search, "feedback");
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("1 result for “feedback”"));
  expect(screen.queryByRole("heading", { name: "Nothing on this page matches" })).toBeNull();
  expect(screen.getByRole("button", { name: "Send feedback" })).toBeTruthy();

  type(search, "version");
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("1 result for “version”"));
  expect(screen.getByText("Version 1.2.3")).toBeTruthy();
});

test("the columns stack by the page's own width, so the hub menu's state counts", () => {
  const css = readFileSync(join(import.meta.dirname, "help.css"), "utf8");
  expect(css).toMatch(/\.help-page \{[^}]*container-type: inline-size/);
  const rule = /@container \(max-width: 780px\) \{[\s\S]*?\n\}/.exec(css)?.[0] ?? "";
  expect(rule).toMatch(/\.help-columns \{[^}]*flex-direction: column/);
  expect(rule).toMatch(/\.help-aside \{[^}]*width: auto/);
  expect(css).not.toContain("@media (max-width: 900px)");
});
