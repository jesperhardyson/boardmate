import { test, expect } from "vitest";
import {
  checkInsightChart,
  checkWikiPageProposal,
  MAX_CHART_POINTS,
  MAX_WIKI_PAGE_CHARS,
  wikiPathError,
  type InsightChart,
  type WikiPageProposal,
} from "./insight";

const W = "11111111-2222-3333-4444-555555555555";

const chart: InsightChart = {
  kind: "bar",
  title: "Velocity",
  unit: "points",
  labels: ["Sprint 1", "Sprint 2"],
  series: [{ name: "Completed", values: [8, 13] }],
};

test("checkInsightChart accepts a small bar or line chart and normalizes text to one line", () => {
  expect(checkInsightChart(chart)).toEqual(chart);
  const line = { ...chart, kind: "line", title: "Burndown\nnow", series: [{ name: "Remaining", values: [5, null] }, { name: "Ideal", values: [5, 0] }] };
  expect(checkInsightChart(line)).toEqual({ ...line, title: "Burndown now" });
});

test("checkInsightChart refuses wrong shapes, too many points or series and non-finite values", () => {
  expect(checkInsightChart(null)).toBeNull();
  expect(checkInsightChart({ ...chart, kind: "pie" })).toBeNull();
  expect(checkInsightChart({ ...chart, labels: [] })).toBeNull();
  expect(checkInsightChart({ ...chart, labels: Array(MAX_CHART_POINTS + 1).fill("x"), series: [{ name: "a", values: Array(MAX_CHART_POINTS + 1).fill(1) }] })).toBeNull();
  // Every series has one value per label.
  expect(checkInsightChart({ ...chart, series: [{ name: "a", values: [1] }] })).toBeNull();
  expect(checkInsightChart({ ...chart, series: [{ name: "a", values: [1, Infinity] }] })).toBeNull();
  expect(checkInsightChart({ ...chart, series: [{ name: "a", values: [1, -2] }] })).toBeNull();
  expect(checkInsightChart({ ...chart, series: [] })).toBeNull();
  expect(checkInsightChart({ ...chart, series: [1, 2, 3, 4].map((n) => ({ name: `s${n}`, values: [1, 2] })) })).toBeNull();
  expect(checkInsightChart({ ...chart, title: "" })).toBeNull();
  expect(checkInsightChart({ ...chart, labels: ["x".repeat(41), "y"] })).toBeNull();
});

test("wikiPathError: a page path starts with /, has no .. or empty segments and short segments", () => {
  expect(wikiPathError("/Release notes/Sprint 12")).toBeNull();
  expect(wikiPathError("/Decisions")).toBeNull();
  expect(wikiPathError("Release notes")).not.toBeNull();
  expect(wikiPathError("/")).not.toBeNull();
  expect(wikiPathError("/a/../b")).not.toBeNull();
  expect(wikiPathError("/a//b")).not.toBeNull();
  expect(wikiPathError(`/${"x".repeat(236)}`)).not.toBeNull();
  expect(wikiPathError(`/${"x".repeat(235)}`)).toBeNull();
  for (const bad of ["/a\nb", "/a#b", "/a?b", "/a\\b", "/a*b", "/a:b", "/a<b", "/a|b", "/a\"b", "/.hidden", "/a/b "]) {
    expect(wikiPathError(bad), bad).not.toBeNull();
  }
  expect(wikiPathError(5)).not.toBeNull();
});

const update: WikiPageProposal = {
  wikiId: W,
  wikiName: "Tailspin.wiki",
  path: "/Release notes",
  mode: "update",
  content: "# Notes\n\n- one",
  etag: '"abc123"',
  diff: ["-# Old", "+# Notes", " ", "+- one"],
};

test("checkWikiPageProposal: update and append need the read's ETag, create has none", () => {
  expect(checkWikiPageProposal(update)).toEqual(update);
  expect(checkWikiPageProposal({ ...update, mode: "append" })).not.toBeNull();
  expect(checkWikiPageProposal({ ...update, etag: undefined })).toBeNull();
  const create = { ...update, mode: "create", etag: undefined, diff: ["+# Notes"] };
  expect(checkWikiPageProposal(create)).toEqual({ ...create, etag: undefined });
  expect(checkWikiPageProposal({ ...create, etag: '"x"' })).toBeNull();
});

test("checkWikiPageProposal refuses a foreign shape: bad wiki id, path, mode, content, ETag, branch or diff", () => {
  expect(checkWikiPageProposal({ ...update, wikiId: "x" })).toBeNull();
  expect(checkWikiPageProposal({ ...update, path: "/a/../b" })).toBeNull();
  expect(checkWikiPageProposal({ ...update, mode: "delete" })).toBeNull();
  expect(checkWikiPageProposal({ ...update, content: "" })).toBeNull();
  expect(checkWikiPageProposal({ ...update, content: "x".repeat(MAX_WIKI_PAGE_CHARS + 1) })).toBeNull();
  expect(checkWikiPageProposal({ ...update, etag: "a\r\nX-Evil: 1" })).toBeNull();
  expect(checkWikiPageProposal({ ...update, version: "main" })).not.toBeNull();
  expect(checkWikiPageProposal({ ...update, version: "a b?c" })).toBeNull();
  expect(checkWikiPageProposal({ ...update, diff: ["?x"] })).toBeNull();
  expect(checkWikiPageProposal({ ...update, diff: "x" })).toBeNull();
});
