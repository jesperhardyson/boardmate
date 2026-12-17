import { expect, test, vi } from "vitest";
import { DOC_LINKS, HELP_SECTIONS, STUCK_LINKS } from "./help-content";
import { filterHelp } from "./help-search";

const rowTitles = (query: string) => filterHelp(query).sections.flatMap((s) => s.rows).map((r) => r.title);

test("an empty or spaces-only query is not a search and keeps everything", () => {
  for (const q of ["", "   "]) {
    const r = filterHelp(q);
    expect(r.searching).toBe(false);
    expect(r.sections).toEqual(HELP_SECTIONS);
    expect(r.stuck).toEqual(STUCK_LINKS);
    expect(r.docs).toEqual(DOC_LINKS);
  }
});

test("'changes' finds the Chat row and the board link, as in the design", () => {
  const r = filterHelp("changes");
  expect(r.searching).toBe(true);
  expect(r.count).toBe(2);
  expect(r.sections.map((s) => s.rows.map((x) => x.title))).toEqual([["Chat"]]);
  expect(r.stuck.map((l) => l.title)).toEqual(["Changes don't show on the board"]);
  expect(r.docs).toEqual([]);
});

test("case and word order don't matter", () => {
  expect(rowTitles("STEPS test")).toEqual(["Test steps"]);
});

test("every word must match", () => {
  expect(filterHelp("sprint velocity").count).toBe(0);
});

test("the where label and keywords are searched", () => {
  expect(rowTitles("tab")).toContain("Break down");
  expect(rowTitles("instructions")).toEqual(["Project context"]);
});

test("a section's title finds its rows; its how line and note don't", () => {
  expect(rowTitles("backlogs")).toEqual(["Ask Boardmate"]);
  expect(rowTitles("hub")).toEqual(["Chat", "Project context"]);
  expect(filterHelp("same menu").count).toBe(0);
});

test("what the side column offers can be found", () => {
  for (const q of ["feedback", "email", "support", "still need help"]) {
    expect(filterHelp(q).count, q).toBeGreaterThan(0);
  }
  for (const q of ["version", "changelog", "github", "source code"]) {
    const r = filterHelp(q);
    expect(r.about, q).toBe(true);
    expect(r.count, q).toBeGreaterThan(0);
  }
  for (const q of ["documentation", "docs"]) expect(filterHelp(q).docs, q).toEqual(DOC_LINKS);
  expect(filterHelp("stuck").stuck).toEqual(STUCK_LINKS);
});

test("the side groups stay out of searches that don't concern them", () => {
  const r = filterHelp("changes");
  expect(r.about).toBe(false);
  expect(r.count).toBe(2);
});

test("a row without a where label or keywords doesn't match on missing fields", () => {
  expect(filterHelp("undefined").count).toBe(0);
  expect(filterHelp("fine").count).toBe(0);
});

test("regex characters are plain text", () => {
  expect(() => filterHelp("c++ (")).not.toThrow();
  expect(filterHelp("c++ (").count).toBe(0);
});

test("in a translated page, the rows, links and search words are the translation's", async () => {
  vi.resetModules();
  globalThis.__bmStrings = { help: { "help.chat.title": "Chat (sv)", "help.words.about": "om (sv)" } };
  try {
    const content = await import("./help-content");
    const search = await import("./help-search");
    expect(content.HELP_SECTIONS[0]!.rows[0]!.title).toBe("Chat (sv)");
    // A key the translation lacks stays English.
    expect(content.HELP_SECTIONS[0]!.rows[1]!.title).toBe("Project context");
    expect(search.filterHelp("om (sv)").about).toBe(true);
  } finally {
    globalThis.__bmStrings = undefined;
  }
});
