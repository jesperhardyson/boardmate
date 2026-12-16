import { test, expect, vi } from "vitest";
import { render } from "@testing-library/preact";
import type { SourceRef } from "@boardmate/shared";

const getHost = vi.fn();
vi.mock("azure-devops-extension-sdk", () => ({ getHost: () => getHost() }));

import { SourceChip, SourcesRow } from "./SourceChip";

const ORG = "https://dev.azure.com/org";
const wiki: SourceRef = {
  key: "s00000001",
  kind: "wiki",
  title: "Release routine",
  url: `${ORG}/proj/_wiki/wikis/W/1/Release`,
  detail: "/Routines/Release",
};
const repo: SourceRef = { key: "s00000002", kind: "repo", title: "README.md", url: `${ORG}/proj/_git/app?path=/README.md` };
const learn: SourceRef = {
  key: "s00000003",
  kind: "msdocs",
  title: "About sprints",
  url: "https://learn.microsoft.com/en-us/azure/devops/boards/sprints/",
  detail: "Add iterations and set iteration dates",
};
const all = new Map([wiki, repo, learn].map((s) => [s.key, s]));

/** The chip for the key k in an answer with the text text. */
const chip = (k: string, text: string, orgUrl?: string, sources: ReadonlyMap<string, SourceRef> = all) =>
  render(<SourceChip k={k} text={text} sources={sources} orgUrl={orgUrl} />).container;

test("number chip: the number is the source's place among the answer's used sources, the name 'Source N: <title>'", () => {
  const text = `A [source:${learn.key}] B [Source: ${wiki.key}] C [source:${learn.key}]`;
  const a = chip(wiki.key, text, ORG).querySelector("a")!;
  expect(a.textContent).toBe("2");
  expect(a.getAttribute("aria-label")).toBe("Source 2: Release routine");
  expect(a.getAttribute("href")).toBe(wiki.url);
  expect(a.target).toBe("_blank");
  expect(a.rel).toBe("noopener noreferrer");
  expect(a.className).toContain("src-num");
  expect(a.className).toContain("src-chip-wiki");
  const first = chip(learn.key, text).querySelector("a")!;
  expect(first.textContent).toBe("1");
  expect(first.getAttribute("aria-label")).toBe("Source 1: About sprints");
});

test("an unknown key gives no chip", () => {
  expect(chip("s99999999", "A [source:s99999999]").innerHTML).toBe("");
});

test("a URL outside learn.microsoft.com or orgUrl becomes a number without a link", () => {
  const cases: [SourceRef, string | undefined][] = [
    [{ ...learn, url: "https://evil.example/learn.microsoft.com/" }, ORG],
    [{ ...learn, url: "https://learn.microsoft.com.evil.example/x" }, ORG],
    [{ ...learn, url: "http://learn.microsoft.com/x" }, ORG],
    [{ ...wiki, url: "https://dev.azure.com/org-evil/proj/_wiki/x" }, ORG],
    [{ ...wiki, url: "https://evil.example/x" }, ORG],
    // An msdocs address for a wiki source doesn't count.
    [{ ...wiki, url: "https://learn.microsoft.com/x" }, ORG],
    // Without orgUrl (e.g. ADO Server) wiki and repo are always text.
    [wiki, undefined],
    [repo, undefined],
  ];
  for (const [s, org] of cases) {
    const c = chip(s.key, `[source:${s.key}]`, org, new Map([[s.key, s]]));
    expect(c.querySelector("a"), s.url).toBeNull();
    expect(c.querySelector(".src-num")?.textContent, s.url).toBe("1");
    expect(c.querySelector(".src-num")?.getAttribute("title"), s.url).toBe(`Source 1: ${s.title}`);
  }
});

test("HTML in the title renders as text", () => {
  const evil: SourceRef = { ...learn, title: '<img src=x onerror="alert(1)"><b>fet</b>', detail: "<i>x</i>" };
  const sources = new Map([[evil.key, evil]]);
  const { container } = render(
    <>
      <SourceChip k={evil.key} text={`[source:${evil.key}]`} sources={sources} />
      <SourcesRow text={`[source:${evil.key}]`} sources={sources} />
    </>,
  );
  expect(container.querySelector("img, b, i")).toBeNull();
  expect(container.querySelector(".src-chip-title")?.textContent).toBe(evil.title);
});

test("the Sources cards: unique sources in order, number, title, section/path, host and Open", () => {
  const text = `B [source:${repo.key}] A [Source:${wiki.key}] again [source:${repo.key}] unknown [source:s99999999] L [source: ${learn.key}]`;
  const { container } = render(<SourcesRow text={text} sources={all} orgUrl={ORG} />);
  const row = container.querySelector(".src-row")!;
  expect(row.querySelector(".src-row-label")?.textContent).toBe("Sources");
  const cards = Array.from(row.querySelectorAll<HTMLAnchorElement>("a.src-card"));
  expect(cards.map((c) => c.querySelector(".src-chip-title")?.textContent)).toEqual(["README.md", "Release routine", "About sprints"]);
  expect(cards.map((c) => c.querySelector(".src-n")?.textContent)).toEqual(["1", "2", "3"]);
  expect(cards.map((c) => c.getAttribute("href"))).toEqual([repo.url, wiki.url, learn.url]);
  for (const c of cards) {
    expect(c.target).toBe("_blank");
    expect(c.rel).toBe("noopener noreferrer");
  }
  expect(cards[0]!.querySelector(".src-card-meta")?.textContent).toBe("Repo docs");
  expect(cards[1]!.querySelector(".src-card-meta")?.textContent).toBe("/Routines/Release · Wiki");
  expect(cards[2]!.querySelector(".src-card-meta")?.textContent).toBe(
    "Section: Add iterations and set iteration dates · Microsoft Learn · CC BY 4.0",
  );
  expect(cards.map((c) => c.querySelector(".src-open")?.textContent)).toEqual(["Open in repo ↗", "Open in wiki ↗", "Open ↗"]);
  // The arrow is decoration; the license shows once.
  expect(cards[2]!.querySelector(".src-open [aria-hidden='true']")?.textContent).toBe("↗");
  expect(row.querySelectorAll(".src-license")).toHaveLength(1);
});

test("a Sources card without an allowed URL isn't a link and has no Open", () => {
  const { container } = render(<SourcesRow text={`[source:${wiki.key}]`} sources={all} />);
  expect(container.querySelector("a")).toBeNull();
  expect(container.querySelector(".src-card .src-chip-title")?.textContent).toBe("Release routine");
  expect(container.querySelector(".src-open")).toBeNull();
});

test("the Sources row isn't shown when the answer has no known sources", () => {
  const { container } = render(<SourcesRow text="nothing [source:s99999999]" sources={new Map([[wiki.key, wiki]])} />);
  expect(container.querySelector(".src-row")).toBeNull();
});

test("the origin row: the source kinds actually cited, the project's own first", () => {
  const origin = (text: string) => render(<SourcesRow text={text} sources={all} origin />).container;
  expect(origin(`[source:${learn.key}]`).querySelector(".src-origin")?.textContent).toBe(
    "From the Azure DevOps documentation",
  );
  expect(origin(`[source:${wiki.key}]`).textContent).toBe("From the project wiki");
  expect(origin(`[source:${repo.key}]`).textContent).toBe("From the repo docs");
  expect(origin(`[source:${learn.key}] [source:${wiki.key}]`).textContent).toBe(
    "From the project wiki and the Azure DevOps documentation",
  );
  // No cited known sources → no row; the origin row has no cards.
  expect(origin("[source:s99999999]").innerHTML).toBe("");
  expect(origin(`[source:${wiki.key}]`).querySelector(".src-row")).toBeNull();
});

test("legacy {org}.visualstudio.com: sources at the engine's dev.azure.com base are linked, other orgs aren't", () => {
  getHost.mockReturnValue({ name: "org", isHosted: true });
  try {
    const legacy = "https://org.visualstudio.com";
    const other: SourceRef = { ...repo, key: "s00000004", url: "https://dev.azure.com/other/proj/_git/app" };
    const sources = new Map([wiki, other].map((s) => [s.key, s]));
    const text = `A [source:${wiki.key}] B [source:${other.key}]`;
    expect(chip(wiki.key, text, legacy, sources).querySelector("a")?.getAttribute("href")).toBe(wiki.url);
    expect(chip(other.key, text, legacy, sources).querySelector("a")).toBeNull();
    const { container } = render(<SourcesRow text={text} sources={sources} orgUrl={legacy} />);
    expect(Array.from(container.querySelectorAll("a.src-card")).map((a) => a.getAttribute("href"))).toEqual([wiki.url]);
  } finally {
    getHost.mockReset();
  }
});

test("a marker inside a fenced code block (shown as code, no chip) doesn't take a number", () => {
  const text = `Example:\n\`\`\`md\nSee [source:${learn.key}]\n\`\`\`\nThe routine [source:${wiki.key}]`;
  expect(chip(wiki.key, text, ORG).querySelector("a")!.textContent).toBe("1");
  const row = render(<SourcesRow text={text} sources={all} orgUrl={ORG} />).container;
  expect(row.textContent).toContain(wiki.title);
  expect(row.textContent).not.toContain(learn.title);
});
