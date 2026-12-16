import { test, expect } from "vitest";
import { checkCodeCard, checkCodeSettings, codeToolGroups, DEFAULT_CODE_SETTINGS, MAX_LIST_ROWS, type CodeCard } from "./code";

test("checkCodeSettings: default, repos \"all\" or id list, wrong shape → null", () => {
  expect(DEFAULT_CODE_SETTINGS).toEqual({ enabled: false, repos: "all", pullRequests: true, files: true, diff: false });
  const s = { enabled: true, repos: ["a"], pullRequests: true, files: false, diff: true };
  expect(checkCodeSettings(s)).toEqual(s);
  expect(checkCodeSettings({ ...s, repos: "all", unknown: 1 })).toEqual({ ...s, repos: "all" });
  expect(checkCodeSettings({ ...s, repos: Array.from({ length: 101 }, (_, i) => `r${i}`) })).toBeNull();
  expect(checkCodeSettings({ ...s, repos: [""] })).toBeNull();
  expect(checkCodeSettings({ ...s, repos: ["x".repeat(65)] })).toBeNull();
  expect(checkCodeSettings({ ...s, enabled: "yes" })).toBeNull();
  expect(checkCodeSettings(null)).toBeNull();
  expect(checkCodeSettings([])).toBeNull();
});

test("codeToolGroups: turned off or repos [] → all false; diff requires pullRequests", () => {
  const on = { enabled: true, repos: "all" as const, pullRequests: true, files: true, diff: true };
  expect(codeToolGroups(on)).toEqual({ pullRequests: true, files: true, diff: true });
  expect(codeToolGroups({ ...on, enabled: false })).toEqual({ pullRequests: false, files: false, diff: false });
  expect(codeToolGroups({ ...on, repos: [] })).toEqual({ pullRequests: false, files: false, diff: false });
  expect(codeToolGroups({ ...on, pullRequests: false })).toEqual({ pullRequests: false, files: true, diff: false });
});

const PR = {
  id: 812,
  title: "Export PDF",
  state: "active",
  isDraft: false,
  repo: "finance-web",
  sourceBranch: "feature/pdf",
  targetBranch: "main",
  author: "Anna S.",
  created: "2026-10-18T09:00:00Z",
  pill: "waiting-on-you",
  url: "https://ado/coll/p/_git/finance-web/pullrequest/812",
};

test("checkCodeCard: a URL with credentials makes the card invalid; a kept URL is the parsed, normalized one", () => {
  const card = { kind: "pr-list", key: "k1a2b3c", heading: "Waiting for your review", prs: [PR], total: 1 };
  expect(checkCodeCard({ ...card, prs: [{ ...PR, url: "https://user:secret@ado/x" }] })).toBeNull();
  expect(checkCodeCard({ ...card, prs: [{ ...PR, url: "https://user@ado/x" }] })).toBeNull();
  const kept = checkCodeCard({ ...card, prs: [{ ...PR, url: "HTTPS://ADO/coll/p" }] }) as Extract<CodeCard, { kind: "pr-list" }>;
  expect(kept.prs[0].url).toBe("https://ado/coll/p");
});

test("checkCodeCard: a valid pr-list card is kept; javascript: URL → null; invalid key → null; overly long lists are truncated", () => {
  const card = { kind: "pr-list", key: "k1a2b3c", heading: "Waiting for your review", prs: [PR], total: 1 };
  expect(checkCodeCard(card)).toEqual(card);
  expect(checkCodeCard({ ...card, prs: [{ ...PR, url: "javascript:alert(1)" }] })).toBeNull();
  expect(checkCodeCard({ ...card, key: "k1" })).toBeNull();
  expect(checkCodeCard({ ...card, key: "x1a2b3c" })).toBeNull();
  expect(checkCodeCard({ ...card, kind: "unknown" })).toBeNull();
  const many = checkCodeCard({ ...card, prs: Array.from({ length: 30 }, () => PR), total: 30 }) as Extract<CodeCard, { kind: "pr-list" }>;
  expect(many.prs).toHaveLength(20);
  const long = checkCodeCard({ ...card, prs: [{ ...PR, title: "x".repeat(500) }] }) as Extract<CodeCard, { kind: "pr-list" }>;
  expect(long.prs[0].title).toHaveLength(200);
});

test("checkCodeCard: pr, code-hits, code-file and code-diff", () => {
  const pr = {
    kind: "pr",
    key: "kaaaaaa",
    pr: {
      ...PR,
      reviewers: [{ name: "Erik", vote: 10, required: false }],
      workItems: [4120],
      threads: { open: 1, resolved: 3 },
      files: [{ path: "/src/a.cs", change: "rename", originalPath: "/src/b.cs" }],
      filesTotal: 1,
    },
  };
  expect(checkCodeCard(pr)).toEqual(pr);
  expect(checkCodeCard({ ...pr, pr: { ...pr.pr, files: [{ path: "/a", change: "moved" }] } })).toBeNull();
  const line = { n: 43, text: "var doc = x;", hit: true };
  const hits = { kind: "code-hits", key: "kbbbbbb", query: "PdfDocument", total: 14, hits: [{ repo: "r", branch: "main", path: "/a.cs", url: "https://ado/x", lines: [line] }] };
  expect(checkCodeCard(hits)).toEqual(hits);
  const file = { kind: "code-file", key: "kcccccc", file: { repo: "r", branch: "main", path: "/a.cs", url: "https://ado/x", from: 40, to: 41, total: 212, lines: [line], truncated: false } };
  expect(checkCodeCard(file)).toEqual(file);
  const diff = {
    kind: "code-diff",
    key: "kdddddd",
    diff: {
      prId: 812,
      repo: "r",
      path: "/a.cs",
      change: "edit",
      added: 1,
      removed: 1,
      url: "https://ado/x",
      hunks: [{ header: "@@ -1,1 +1,1 @@", lines: [{ kind: "del", old: 1, text: "a" }, { kind: "add", new: 1, text: "b" }] }],
      truncated: false,
    },
  };
  expect(checkCodeCard(diff)).toEqual(diff);
  expect(checkCodeCard({ ...diff, diff: { ...diff.diff, hunks: [{ header: "x", lines: [{ kind: "?", text: "a" }] }] } })).toBeNull();
});

test("checkCodeCard: wi-list (the work item list) is kept; long texts and too many rows are truncated; wrong shape → null", () => {
  const row = { id: 3, title: "Filter the list", type: "User Story", state: "New" };
  const card = { kind: "wi-list", key: "k0a1b2c", heading: "My bugs", total: 2, items: [row, { ...row, id: 4, assignedTo: "Anna S." }] };
  expect(checkCodeCard(card)).toEqual(card);
  expect(checkCodeCard({ ...card, more: true })).toEqual({ ...card, more: true });
  const { heading: _h, ...noHeading } = card;
  expect(checkCodeCard(noHeading)).toEqual(noHeading);
  expect(MAX_LIST_ROWS).toBe(25);
  const many = { ...card, total: 40, items: Array.from({ length: 40 }, (_, i) => ({ ...row, id: i + 1 })) };
  expect((checkCodeCard(many) as Extract<CodeCard, { kind: "wi-list" }>).items).toHaveLength(MAX_LIST_ROWS);
  const long = checkCodeCard({ ...card, items: [{ ...row, title: "x".repeat(500), assignedTo: "y".repeat(500) }] }) as Extract<CodeCard, { kind: "wi-list" }>;
  expect(long.items[0].title).toHaveLength(200);
  expect(long.items[0].assignedTo).toHaveLength(256);
  expect(checkCodeCard({ ...card, items: [{ ...row, id: 0 }] })).toBeNull();
  expect(checkCodeCard({ ...card, items: [{ ...row, id: "3" }] })).toBeNull();
  expect(checkCodeCard({ ...card, items: [{ ...row, state: 1 }] })).toBeNull();
  expect(checkCodeCard({ ...card, total: "2" })).toBeNull();
  expect(checkCodeCard({ ...card, more: "yes" })).toBeNull();
});
