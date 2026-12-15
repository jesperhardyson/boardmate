import { test, expect } from "vitest";
import { render, fireEvent } from "@testing-library/preact";
import { CheckedCodeCard, RefListCard, UnplacedCodeCards } from "./CodeCard";

const refLink = (id: number, key: string) => (
  <a key={key} data-ref={id} href={`#${id}`}>
    #{id}
  </a>
);

const PR = {
  id: 812,
  title: "Export quarterly report as PDF",
  state: "active",
  isDraft: false,
  repo: "finance-web",
  sourceBranch: "feature/pdf-export",
  targetBranch: "main",
  author: "Anna S.",
  created: "2026-10-18T09:00:00Z",
  url: "https://ado/coll/p1/_git/finance-web/pullrequest/812",
};

const show = (raw: unknown) => render(<CheckedCodeCard raw={raw} renderRef={refLink} />).container;

test("CodeCard pr-list: a row per PR with a link, a gray metadata row and a pill", () => {
  const c = show({
    kind: "pr-list",
    key: "k000001",
    heading: "Waiting for your review",
    total: 3,
    prs: [
      { ...PR, pill: "waiting-on-you" },
      { ...PR, id: 815, pill: "waiting-on-team" },
      { ...PR, id: 7, state: "completed", closed: "2026-10-12T09:00:00Z" },
    ],
  });
  expect(c.querySelector(".code-card-head")?.textContent).toContain("Waiting for your review · 3");
  const rows = c.querySelectorAll(".code-pr-row");
  expect(rows).toHaveLength(3);
  const link = rows[0].querySelector("a")!;
  expect(link.textContent).toBe("!812 Export quarterly report as PDF");
  expect(link.getAttribute("href")).toBe(PR.url);
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  expect(rows[0].querySelector(".code-meta")?.textContent).toContain("finance-web · feature/pdf-export → main · Anna S.");
  expect(rows[0].querySelector(".code-pill")?.textContent).toBe("Waiting for you");
  expect(rows[1].querySelector(".code-pill")?.textContent).toBe("Waiting for your team");
  expect(rows[2].querySelector(".code-pill")?.textContent).toBe("Completed");
});

test("CodeCard pr: reviewers with vote and (required), work item chips via renderRef, threads, files with change type", () => {
  const files = Array.from({ length: 12 }, (_, i) => ({ path: `/src/f${i}.cs`, change: "edit" }));
  const c = show({
    kind: "pr",
    key: "k000002",
    pr: {
      ...PR,
      isDraft: true,
      reviewers: [
        { name: "Erik L.", vote: 10, required: false },
        { name: "Team Finance", vote: 0, required: true },
        { name: "Sara K.", vote: -10, required: false },
      ],
      workItems: [4120, 4133],
      threads: { open: 1, resolved: 3 },
      files: [{ path: "/src/New.cs", change: "rename", originalPath: "/src/Old.cs" }, { path: "/src/Removed.cs", change: "delete" }, ...files],
      filesTotal: 14,
    },
  });
  expect(c.querySelector(".code-pill")?.textContent).toBe("Draft");
  const reviewers = [...c.querySelectorAll(".code-reviewer")].map((r) => r.textContent);
  expect(reviewers).toEqual(["Erik L.✓ Approved", "Team Finance (required)No vote", "Sara K.✗ Rejected"]);
  expect([...c.querySelectorAll("[data-ref]")].map((a) => a.getAttribute("data-ref"))).toEqual(["4120", "4133"]);
  expect(c.textContent).toContain("1 active · 3 resolved");
  expect(c.textContent).toContain("Changed files · 14");
  expect(c.textContent).toContain("renamed from /src/Old.cs");
  expect(c.textContent).toContain("deleted");
  // The first ten files show; the rest behind a button.
  expect(c.querySelectorAll(".code-file-row")).toHaveLength(10);
  fireEvent.click(c.querySelector(".code-more")!);
  expect(c.querySelectorAll(".code-file-row")).toHaveLength(14);
});

test("CodeCard code-hits: matching line marked (aria), line numbers, link to ADO", () => {
  const c = show({
    kind: "code-hits",
    key: "k000003",
    query: "PdfDocument",
    total: 14,
    hits: [
      {
        repo: "finance-web",
        branch: "main",
        path: "/src/Reports/ReportExporter.cs",
        url: "https://ado/coll/p1/_git/finance-web?path=x&line=43",
        lines: [
          { n: 42, text: "    {" },
          { n: 43, text: "        var doc = new PdfDocument(x);", hit: true },
        ],
      },
    ],
  });
  expect(c.querySelector(".code-card-head")?.textContent).toContain("Code results · 1 of 14");
  const hit = c.querySelector(".code-line.is-hit")!;
  expect(hit.getAttribute("aria-label")).toBe("Match on line 43");
  expect([...c.querySelectorAll(".code-ln")].map((n) => n.textContent)).toEqual(["42", "43"]);
  expect(c.querySelector('a[href="https://ado/coll/p1/_git/finance-web?path=x&line=43"]')?.textContent).toBe("/src/Reports/ReportExporter.cs");
  // C#: keywords are colored, the text is still exactly the line.
  expect(hit.querySelector(".tok-keyword")).not.toBeNull();
  expect(hit.querySelector(".code-text")?.textContent).toBe("        var doc = new PdfDocument(x);");
});

test("CodeCard code-file and code-diff: line numbers; diff lines with + and − as text", () => {
  const file = show({
    kind: "code-file",
    key: "k000004",
    file: {
      repo: "finance-web",
      branch: "main",
      path: "/src/a.ts",
      url: "https://ado/f",
      from: 40,
      to: 41,
      total: 212,
      truncated: false,
      lines: [{ n: 40, text: "const a = 1;" }, { n: 41, text: "return a;" }],
    },
  });
  expect(file.textContent).toContain("lines 40–41 of 212");
  expect(file.querySelector('a[href="https://ado/f"]')?.textContent).toBe("Open in Azure DevOps");
  const diff = show({
    kind: "code-diff",
    key: "k000005",
    diff: {
      prId: 812,
      repo: "finance-web",
      path: "/src/a.cs",
      change: "edit",
      added: 1,
      removed: 1,
      url: "https://ado/d",
      truncated: true,
      hunks: [{ header: "@@ -9,2 +9,2 @@", lines: [{ kind: "ctx", old: 9, new: 9, text: "x" }, { kind: "del", old: 10, text: "a" }, { kind: "add", new: 10, text: "b" }] }],
    },
  });
  expect(diff.querySelector(".code-card-head")?.textContent).toContain("+1 −1");
  const signs = [...diff.querySelectorAll(".code-sign")].map((s) => s.textContent);
  expect(signs).toEqual([" ", "−", "+"]);
  expect(diff.textContent).toContain("@@ -9,2 +9,2 @@");
  expect(diff.textContent).toContain("The change is shortened");
});

test("CodeCard: invalid card → nothing renders", () => {
  expect(show({ kind: "pr-list", key: "bad", heading: "x", prs: [], total: 0 }).innerHTML).toBe("");
  expect(show({ kind: "code-file", key: "k000006", file: { url: "javascript:alert(1)" } }).innerHTML).toBe("");
});

// ---- The work item list (wi-list, "list-card") ----

const ROW = { id: 3, title: "Filter the work item list by state", type: "User Story", state: "New" };
const TYPES = new Map([["User Story", { name: "User Story", color: "009ccc", iconDataUri: "data:image/svg+xml;base64,PHN2Zy8+", states: { New: "#b2b2b2", Active: "javascript:x" } }]]);
const showList = (raw: unknown, workItemUrl?: (id: number) => string) =>
  render(<CheckedCodeCard raw={raw} renderRef={refLink} workItemUrl={workItemUrl} types={TYPES} />).container;

test("CodeCard wi-list: one row per work item — type icon, #id and full title as one link, state dot + label, assignee", () => {
  const c = showList(
    { kind: "wi-list", key: "k0a1b2c", total: 2, items: [{ ...ROW, assignedTo: "Anna S." }, { ...ROW, id: 4, title: "Second", state: "Active" }] },
    (id) => `https://ado/p/_workitems/edit/${id}`,
  );
  const card = c.querySelector(".code-card")!;
  expect(card.classList.contains("wi-list")).toBe(true);
  expect(card.querySelector(".code-card-head")?.textContent).toBe("2 work items");
  // A real list, so screen readers announce the count.
  const rows = c.querySelectorAll("ul.wi-list-rows > li.code-wi-row");
  expect(rows).toHaveLength(2);
  const link = rows[0].querySelector("a")!;
  expect(link.getAttribute("href")).toBe("https://ado/p/_workitems/edit/3");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.textContent).toBe("#3 Filter the work item list by state");
  // The title is never cut in the markup (CSS clamps it to two lines).
  expect(rows[0].querySelector(".code-wi-title")?.textContent).toBe("Filter the work item list by state");
  expect(rows[0].querySelector(".code-wi-state")?.textContent).toBe("New");
  expect(rows[0].querySelector(".code-wi-who")?.textContent).toBe("Anna S.");
  expect(rows[1].querySelector(".code-wi-who")).toBeNull();
  // The state color is validated again: only #rrggbb ends up in style.
  expect((rows[0].querySelector(".code-wi-dot") as HTMLElement).style.background).not.toBe("");
  expect(rows[1].querySelector(".code-wi-dot")).toBeNull();
  // The type icon (validated data URI) carries the type as its name; without an icon the type is text.
  const icon = rows[0].querySelector("img")!;
  expect(icon.getAttribute("src")).toBe("data:image/svg+xml;base64,PHN2Zy8+");
  expect(icon.getAttribute("alt")).toBe("User Story");
  const plain = showList({ kind: "wi-list", key: "k0a1b2d", total: 1, items: [{ ...ROW, type: "Bug" }] });
  expect(plain.querySelector("img")).toBeNull();
  expect(plain.querySelector(".code-wi-type")?.textContent).toBe("Bug");
});

test("CodeCard wi-list: heading with the query's name and the count; the first 10 rows, \"Showing 10 of N\" and Show all", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ ...ROW, id: i + 1 }));
  const head = (c: Element) => c.querySelector(".code-card-head > :first-child")?.textContent;
  expect(head(showList({ kind: "wi-list", key: "k000001", total: 1, items: rows(1) }))).toBe("1 work item");
  const big = showList({ kind: "wi-list", key: "k000002", heading: "My bugs", total: 40, items: rows(25) });
  expect(head(big)).toBe("My bugs · 40 work items");
  expect(big.querySelectorAll(".code-wi-row")).toHaveLength(10);
  expect(big.querySelector(".code-card-head .code-meta")?.textContent).toBe("Showing 10 of 40");
  fireEvent.click(big.querySelector(".code-card-head button")!);
  expect(big.querySelectorAll(".code-wi-row")).toHaveLength(25);
  // All fetched rows shown: the rest are in Azure DevOps, no button.
  expect(big.querySelector(".code-card-head .code-meta")?.textContent).toBe("Showing 25 of 40");
  expect(big.querySelector(".code-card-head button")).toBeNull();
  // "more": the tool knows there are more than it fetched.
  const more = showList({ kind: "wi-list", key: "k000003", total: 8, more: true, items: rows(8) });
  expect(head(more)).toBe("8+ work items");
  expect(more.querySelector(".code-card-head .code-meta")?.textContent).toBe("Showing 8 of 8+");
  // All rows shown and nothing more: no meta, no button.
  const all = showList({ kind: "wi-list", key: "k000004", total: 3, items: rows(3) });
  expect(all.querySelector(".code-card-head .code-meta")).toBeNull();
  expect(all.querySelector(".code-card-head button")).toBeNull();
  // Without an address the row is text.
  expect(more.querySelector(".code-wi-row a")).toBeNull();
  expect(more.querySelector(".code-wi-row")?.textContent).toContain("#1 Filter");
});

test("UnplacedCodeCards: a list card without a marker isn't shown (an internal lookup), code cards are", () => {
  const cards = new Map<string, { at: number; raw: unknown }>([
    ["k0a1b2c", { at: 1, raw: { kind: "wi-list", key: "k0a1b2c", total: 1, items: [ROW] } }],
    ["k000009", { at: 1, raw: { kind: "pr-list", key: "k000009", heading: "Active", total: 1, prs: [PR] } }],
  ]);
  const { container } = render(<UnplacedCodeCards cards={cards} anchor={1} text="No card here." renderRef={refLink} />);
  expect([...container.querySelectorAll(".code-card")].map((el) => (el as HTMLElement).dataset.key)).toEqual(["k000009"]);
});

// ---- A markdown list of only work item references as the list card (RefListCard) ----

const REFS = new Map([
  [54, { id: 54, title: "Earn points on every app order", type: "User Story", state: "New" }],
  [55, { id: 55, title: "Redeem points at checkout", type: "User Story", state: "Active" }],
  [56, { id: 56, title: "", type: "Bug", state: "New" }],
]);
const BULLETS = <ul data-fallback="" />;
const showRefs = (entries: { id: number; rest: string }[], more: Partial<Parameters<typeof RefListCard>[0]> = {}) =>
  render(
    <RefListCard
      entries={entries}
      refs={REFS}
      cards={new Map()}
      text=""
      fallback={BULLETS}
      workItemUrl={(id) => `https://ado/${id}`}
      {...more}
    />,
  ).container;

test("RefListCard: known references become the list card with full titles; a repeat of the fields is dropped, a short note after a dash or colon is kept", () => {
  const c = showRefs([
    { id: 54, rest: "— Earn points on every app order (New)" },
    { id: 55, rest: ": waiting on the **payment** team" },
  ]);
  expect(c.querySelector("[data-fallback]")).toBeNull();
  expect(c.querySelector(".code-card-head")?.textContent).toBe("2 work items");
  const rows = c.querySelectorAll(".code-wi-row");
  expect(rows[0].querySelector("a")?.textContent).toBe("#54 Earn points on every app order");
  expect(rows[0].querySelector(".code-wi-note")).toBeNull();
  expect(rows[1].querySelector(".code-wi-note")?.textContent).toBe("waiting on the payment team");
  expect(rows[1].querySelector(".code-wi-state")?.textContent).toBe("Active");
});

test("RefListCard: an unknown work item, text glued after the id without a dash or colon, or a long note → the bullets", () => {
  expect(showRefs([{ id: 54, rest: "" }, { id: 99, rest: "" }]).querySelector("[data-fallback]")).not.toBeNull();
  expect(showRefs([{ id: 54, rest: "" }, { id: 56, rest: "" }]).querySelector("[data-fallback]")).not.toBeNull();
  expect(showRefs([{ id: 54, rest: "" }, { id: 55, rest: "blocks the release" }]).querySelector("[data-fallback]")).not.toBeNull();
  expect(showRefs([{ id: 54, rest: "" }, { id: 55, rest: `— ${"word ".repeat(30)}` }]).querySelector("[data-fallback]")).not.toBeNull();
  expect(showRefs([{ id: 54, rest: "" }, { id: 55, rest: "— see #54" }]).querySelector("[data-fallback]")).not.toBeNull();
  // The note keeps its own text after the first separator that isn't a repeat.
  const due = showRefs([{ id: 54, rest: "Earn points on every app order — due: Friday" }, { id: 55, rest: "" }]);
  expect(due.querySelector(".code-wi-note")?.textContent).toBe("due: Friday");
});

test("RefListCard: rows come from the question's server list card when it has them (assignee, heading); a placed card with the same items → the bullets, no duplicate", () => {
  const server = { kind: "wi-list", key: "k0a1b2c", heading: "Backlog", total: 2, items: [{ ...REFS.get(54)!, assignedTo: "Anna S." }, REFS.get(55)!] };
  const cards = new Map([["k0a1b2c", { at: 7, raw: server }]]);
  const both = [
    { id: 54, rest: "" },
    { id: 55, rest: "" },
  ];
  const c = showRefs(both, { cards, anchor: 7 });
  expect(c.querySelector(".code-card-head")?.textContent).toBe("Backlog · 2 work items");
  expect(c.querySelector(".code-wi-who")?.textContent).toBe("Anna S.");
  // Another question's card isn't used.
  expect(showRefs(both, { cards, anchor: 8 }).querySelector(".code-wi-who")).toBeNull();
  // The answer already shows that card with its marker.
  expect(showRefs(both, { cards, anchor: 7, text: "[card:k0a1b2c]\n- #54\n- #55" }).querySelector("[data-fallback]")).not.toBeNull();
});
