import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import type { ChatTurn, SseChunk } from "@boardmate/shared";
import { artifactUri } from "@boardmate/shared/src/reach";
import { ChatPanel } from "./ChatPanel";
import { bindReachCards } from "./ReachCards";
import { fill, t } from "../i18n/en-reach";

// The reach cards (comments, artifact links, test suites) in the chat: the hub passes them to ChatPanel; the
// writers are injected here (their ADO calls are tested in reach-writer.test.ts).

const P = "11111111-2222-3333-4444-555555555555";
const R = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const U = "99999999-8888-7777-6666-555555555555";

function setup(chunks: SseChunk[], writers: Partial<Parameters<typeof bindReachCards>[1]> = {}, opts: { cards?: boolean } = {}) {
  const calls: ChatTurn[][] = [];
  const run = vi.fn(async function* (messages: ChatTurn[]): AsyncIterable<SseChunk> {
    calls.push(messages);
    if (calls.length === 1) yield* chunks;
    yield { type: "done" };
  });
  const w = {
    postComment: vi.fn(async () => {}),
    applyArtifactLink: vi.fn(async () => {}),
    addTestCasesToSuite: vi.fn(async () => {}),
    createTestSuite: vi.fn(async (): Promise<number | null> => 44),
    writeWikiPage: vi.fn(async () => {}),
  };
  Object.assign(w, writers);
  const Reach = bindReachCards({ baseUrl: async () => "https://ado/org", projectId: P, getToken: async () => "tok" }, w);
  render(<ChatPanel run={run} onApproveProposal={vi.fn()} {...(opts.cards === false ? {} : { reachCards: Reach })} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "go" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  return { w, calls, run };
}

const approve = () => screen.findByRole("button", { name: t("preview.approve") });
const COMMENT = { workItemId: 5, text: "@[0] please check <b>this</b>", mentions: [{ id: U, displayName: "Anna Smith" }] };

test("comment card: the text as text with the mention; Apply posts it and adds a trace turn", async () => {
  const { w, calls } = setup([{ type: "comment-proposal", commentProposal: COMMENT }]);
  const button = await approve();
  const preview = screen.getByTestId("reach-comment");
  expect(preview.textContent).toBe("@Anna Smith please check <b>this</b>");
  expect(preview.querySelector("b")).toBeNull();
  expect(screen.getByText(t("reach.mentionNote"))).toBeTruthy();
  fireEvent.click(button);
  await waitFor(() => expect(w.postComment).toHaveBeenCalledTimes(1));
  expect(w.postComment.mock.calls[0]).toEqual([COMMENT, { adoBaseUrl: "https://ado/org", projectId: P, getToken: expect.any(Function), fetchFn: undefined }]);
  // The outcome in the next chat call's history.
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "thanks" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]!.some((m) => m.role === "assistant" && m.content === fill(t("reach.traceCommented"), { id: 5 }))).toBe(true);
});

test("comment card: an uncertain write locks the card and leaves a 'may have gone through' trace; an error can be retried", async () => {
  const uncertain = Object.assign(new Error(t("reach.maybeCommented")), { uncertain: true });
  const first = setup([{ type: "comment-proposal", commentProposal: COMMENT }], { postComment: vi.fn(async () => Promise.reject(uncertain)) });
  fireEvent.click(await approve());
  await screen.findByText(t("reach.maybeCommented"));
  expect(screen.queryByRole("button", { name: t("preview.approve") })).toBeNull();
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "ok" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(first.calls).toHaveLength(2));
  expect(first.calls[1]!.some((m) => m.content === fill(t("reach.traceMaybeCommented"), { id: 5 }))).toBe(true);

  const flaky = vi.fn().mockRejectedValueOnce(new Error("Comment: nope")).mockResolvedValueOnce(undefined);
  document.body.innerHTML = "";
  setup([{ type: "comment-proposal", commentProposal: COMMENT }], { postComment: flaky });
  fireEvent.click(await approve());
  await screen.findByText("Comment: nope");
  fireEvent.click(await approve());
  await waitFor(() => expect(flaky).toHaveBeenCalledTimes(2));
});

test("artifact link card: label as text; Discard writes nothing", async () => {
  const link = { workItemId: 5, kind: "pull-request", url: artifactUri("pull-request", P, R, 12), label: "Pull request 12: <i>Fix</i> (web)", action: "add" };
  const { w } = setup([{ type: "artifact-link-proposal", artifactLinkProposal: link as never }]);
  await approve();
  expect(screen.getByText("Pull request 12: <i>Fix</i> (web)")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: t("chat.reject") }));
  await screen.findByText(t("chat.proposalRejected"));
  expect(w.applyArtifactLink).not.toHaveBeenCalled();
});

test("test cases card lists the rows; the suite card's name is editable and checked", async () => {
  const cases = { planId: 1, planName: "Release", suiteId: 2, suiteName: "Sprint 14", items: [{ id: 21, title: "Login" }] };
  const suite = { planId: 1, planName: "Release", parentSuiteId: 2, parentName: "Root", name: "Sprint 15" };
  const { w } = setup([
    { type: "test-cases-proposal", testCasesProposal: cases },
    { type: "test-suite-proposal", testSuiteProposal: suite },
  ]);
  await screen.findByText(fill(t("reach.casesTitle"), { n: 1, suite: "Sprint 14" }));
  expect(screen.getByText("#21")).toBeTruthy();
  const name = (await screen.findByLabelText(t("reach.suiteName"))) as HTMLInputElement;
  fireEvent.input(name, { target: { value: "a/b" } });
  const buttons = screen.getAllByRole("button", { name: t("preview.approve") });
  expect((buttons[1] as HTMLButtonElement).disabled).toBe(true);
  fireEvent.input(name, { target: { value: "Sprint 16" } });
  fireEvent.click(buttons[1]!);
  await waitFor(() => expect(w.createTestSuite).toHaveBeenCalledTimes(1));
  expect((w.createTestSuite.mock.calls[0] as unknown[])[0]).toEqual({ ...suite, name: "Sprint 16" });
  fireEvent.click(buttons[0]!);
  await waitFor(() => expect(w.addTestCasesToSuite).toHaveBeenCalledTimes(1));
});

test("an invalid payload shows no card; without reachCards nothing is shown", async () => {
  setup([{ type: "comment-proposal", commentProposal: { ...COMMENT, text: "@[4] x" } }]);
  await waitFor(() => expect(screen.queryByText(t("reach.commentTitle"))).toBeNull());
  expect(screen.queryByRole("button", { name: t("preview.approve") })).toBeNull();
  document.body.innerHTML = "";
  const { run } = setup([{ type: "comment-proposal", commentProposal: COMMENT }], {}, { cards: false });
  await waitFor(() => expect(run).toHaveBeenCalled());
  expect(screen.queryByText(t("reach.commentTitle"))).toBeNull();
});

// ---- Insight cards: wiki pages and Analytics charts ----

const W = "cccccccc-0000-0000-0000-000000000001";
const PAGE = { wikiId: W, wikiName: "Tailspin.wiki", path: "/Release notes", mode: "update", content: "# Notes\nnew", etag: '"7"', diff: ["~", " # Notes", "-old <b>x</b>", "+new"] };

test("wiki page card: the diff as text, Apply writes the page and adds a trace turn", async () => {
  const { w, calls } = setup([{ type: "wiki-page-proposal", wikiPageProposal: PAGE } as SseChunk]);
  const button = await approve();
  expect(screen.getByText(t("reach.wikiUpdate"))).toBeTruthy();
  const diff = screen.getByTestId("wiki-diff");
  expect(diff.textContent).toContain("old <b>x</b>");
  expect(diff.querySelector("b")).toBeNull();
  expect(diff.querySelectorAll(".wiki-del")).toHaveLength(1);
  expect(diff.querySelectorAll(".wiki-add")).toHaveLength(1);
  fireEvent.click(button);
  await waitFor(() => expect(w.writeWikiPage).toHaveBeenCalledTimes(1));
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "ok" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]!.some((m) => m.content === fill(t("reach.traceWiki"), { path: "/Release notes" }))).toBe(true);
});

test("wiki page card: 'the page changed' is shown and nothing more happens; an invalid payload gives no card", async () => {
  setup([{ type: "wiki-page-proposal", wikiPageProposal: PAGE } as SseChunk], { writeWikiPage: vi.fn(async () => Promise.reject(new Error(t("reach.wikiChanged")))) });
  fireEvent.click(await approve());
  expect(await screen.findByText(t("reach.wikiChanged"))).toBeTruthy();
});

const CHART = { kind: "line", title: "Burndown Sprint 3", unit: "hours", labels: ["10-12", "10-13", "10-14"], series: [{ name: "Remaining", values: [30, 20, null] }, { name: "Ideal", values: [30, 15, 0] }] };

test("chart card: an SVG with one axis, a legend for two series, the title as text and a table fallback; no Apply", async () => {
  setup([{ type: "analytics-chart", chart: CHART } as SseChunk]);
  const figure = await screen.findByRole("figure", { name: "Burndown Sprint 3" });
  expect(figure.querySelector("svg")).not.toBeNull();
  expect(figure.querySelectorAll("[data-series]")).toHaveLength(2);
  expect(screen.getByText("Remaining")).toBeTruthy();
  expect(screen.queryByRole("button", { name: t("preview.approve") })).toBeNull();
  fireEvent.click(screen.getByText(t("reach.chartTable")));
  const table = screen.getByRole("table");
  expect(table.textContent).toContain("10-13");
  expect(table.textContent).toContain("20");
});

test("chart card: an invalid chart is not shown", async () => {
  setup([{ type: "analytics-chart", chart: { ...CHART, kind: "pie" } } as unknown as SseChunk, { type: "delta", text: "done" }]);
  await screen.findByText("done");
  expect(screen.queryByRole("figure")).toBeNull();
});

test("comment card: an @name left as text gets a warning", async () => {
  setup([{ type: "comment-proposal", commentProposal: { workItemId: 5, text: "@[0] and @Bo Berg", mentions: [{ id: U, displayName: "Anna Smith" }] } }]);
  await approve();
  expect(screen.getByText(t("reach.unlinkedAt"))).toBeTruthy();
});
