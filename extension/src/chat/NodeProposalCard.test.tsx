import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { ADO_API_VERSION, type ChatTurn, type NodeProposal, type SseChunk } from "@boardmate/shared";
import { ChatPanel, type ChatRunExtras } from "./ChatPanel";
import { adoHandlers } from "../hub/ado-access";
import { t } from "../i18n/en-node";
import { checkNodeProposal } from "@boardmate/shared/src/node-proposals";

// Validation messages come from shared.
const nodeError = (p: NodeProposal): string => {
  const c = checkNodeProposal(p);
  return c.ok ? "" : c.message;
};

// The node card in the chat, all the way to the ADO calls (adoHandlers + node-writer)
// with a fake fetch.

const res = (status: number, body: unknown = {}) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const SPRINT: NodeProposal = {
  kind: "iteration",
  parentPath: "Tailspin\\Release 2",
  name: "Sprint 7",
  startDate: "2026-11-02",
  finishDate: "2026-11-13",
};

type RunOpts = ChatRunExtras;

function setup(opts: {
  fetchFn: ReturnType<typeof vi.fn>;
  proposal?: NodeProposal;
  team?: string;
  loadNodeWriter?: () => Promise<typeof import("../api/node-writer")>;
}) {
  const calls: { messages: ChatTurn[]; opts?: RunOpts }[] = [];
  const run = vi.fn(async function* (messages: ChatTurn[], _signal: AbortSignal, o?: RunOpts): AsyncIterable<SseChunk> {
    calls.push({ messages, opts: o });
    if (calls.length > 1) {
      yield { type: "done" };
      return;
    }
    yield {
      type: "paths",
      paths: [{ kind: "iteration", path: "Tailspin\\Release 2" }],
      ...(opts.team ? { defaultTeam: opts.team } : {}),
    };
    yield { type: "node-proposal", nodeProposal: opts.proposal ?? SPRINT };
    yield { type: "done" };
  });
  const h = adoHandlers({
    baseUrl: async () => "https://ado/Coll",
    projectId: "proj",
    getToken: async () => "tok",
    fetchFn: opts.fetchFn as unknown as typeof fetch,
    ...(opts.loadNodeWriter ? { loadNodeWriter: opts.loadNodeWriter } : {}),
  });
  const utils = render(<ChatPanel run={run} onApproveProposal={vi.fn()} onCreateNode={h.onCreateNode} />);
  const send = (text: string) => {
    fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: text } });
    fireEvent.click(screen.getByText(t("chat.send")));
  };
  return { ...utils, run, calls, send };
}

const approveButton = () => screen.findByRole("button", { name: t("preview.approve") });
const posts = (fetchFn: ReturnType<typeof vi.fn>) =>
  fetchFn.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST");

test("the card shows the full path and editable name and dates", async () => {
  const fetchFn = vi.fn();
  const { send } = setup({ fetchFn });
  send("create sprint 7");
  await approveButton();
  expect(screen.getByText(t("chat.nodeTitleIteration"))).toBeTruthy();
  expect(screen.getByTestId("node-path").textContent).toContain("Tailspin\\Release 2\\Sprint 7");
  expect((screen.getByLabelText(t("chat.nodeNameLabel")) as HTMLInputElement).value).toBe("Sprint 7");
  expect((screen.getByLabelText(t("chat.nodeStartLabel")) as HTMLInputElement).value).toBe("2026-11-02");
  // Invalid name: the check's error and Apply disabled.
  fireEvent.input(screen.getByLabelText(t("chat.nodeNameLabel")), { target: { value: "Sprint/7" } });
  expect(screen.getByRole("alert").textContent).toBe(nodeError({ ...SPRINT, name: "Sprint/7" }));
  expect((await approveButton()).hasAttribute("disabled")).toBe(true);
  // End date before start.
  fireEvent.input(screen.getByLabelText(t("chat.nodeNameLabel")), { target: { value: "Sprint 8" } });
  fireEvent.input(screen.getByLabelText(t("chat.nodeFinishLabel")), { target: { value: "2026-11-01" } });
  expect(screen.getByRole("alert").textContent).toBe(nodeError({ ...SPRINT, name: "Sprint 8", finishDate: "2026-11-01" }));
  expect(screen.getByTestId("node-path").textContent).toContain("Tailspin\\Release 2\\Sprint 8");
  expect(fetchFn).not.toHaveBeenCalled();
});

test("Apply creates via POST with the right URL", async () => {
  const fetchFn = vi.fn(async () => res(201, { identifier: "guid-7" }));
  const { send, calls } = setup({ fetchFn });
  send("create sprint 7");
  const approve = await approveButton();
  fireEvent.input(screen.getByLabelText(t("chat.nodeNameLabel")), { target: { value: " Sprint 7b " } });
  fireEvent.click(approve);
  await screen.findByText(t("chat.nodeCreated"));
  const p = posts(fetchFn);
  expect(p).toHaveLength(1);
  expect(p[0]![0]).toBe(`https://ado/Coll/proj/_apis/wit/classificationnodes/Iterations/Release%202?api-version=${ADO_API_VERSION}`);
  expect(JSON.parse(String((p[0]![1] as RequestInit).body)).name).toBe("Sprint 7b");
  // The trace turn and, in the next chat call, invalidatePaths.
  await screen.findByText(/Created iteration/);
  send("thanks");
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]!.opts).toEqual({ recentRefs: [], invalidatePaths: true });
  expect(calls[1]!.messages.some((m) => m.role === "assistant" && m.content === "Created iteration Tailspin\\Release 2\\Sprint 7b.")).toBe(true);
  // Only once.
  send("again");
  await waitFor(() => expect(calls).toHaveLength(3));
  expect(calls[2]!.opts).toEqual({ recentRefs: [] });
});

test("addToTeam makes a second POST with the identifier", async () => {
  const fetchFn = vi.fn(async (url: string) => (url.includes("classificationnodes") ? res(201, { identifier: "guid-7" }) : res(200, {})));
  const { send } = setup({ fetchFn, team: "Tailspin Team" });
  send("create sprint 7");
  const box = (await screen.findByLabelText(t("chat.nodeAddToTeam").replace("{team}", "Tailspin Team"))) as HTMLInputElement;
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  fireEvent.click(await approveButton());
  await screen.findByText(t("chat.nodeCreated"));
  const p = posts(fetchFn);
  expect(p).toHaveLength(2);
  expect(p[1]![0]).toBe(`https://ado/Coll/proj/Tailspin%20Team/_apis/work/teamsettings/iterations?api-version=${ADO_API_VERSION}`);
  expect(JSON.parse(String((p[1]![1] as RequestInit).body))).toEqual({ id: "guid-7" });
});

test("without a known default team no team checkbox is shown", async () => {
  const { send } = setup({ fetchFn: vi.fn(), proposal: { ...SPRINT, addToTeam: true } });
  send("create sprint 7");
  await approveButton();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

test("403 shows a permission message", async () => {
  const fetchFn = vi.fn(async () => res(403));
  const { send } = setup({ fetchFn });
  send("create sprint 7");
  fireEvent.click(await approveButton());
  expect((await screen.findByRole("alert")).textContent).toBe("You don't have permission to create sprints or areas in the project.");
  // Error → can be retried.
  expect((await approveButton()).hasAttribute("disabled")).toBe(false);
});

test("a network error locks the card", async () => {
  const fetchFn = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  const { send, calls } = setup({ fetchFn });
  send("create sprint 7");
  fireEvent.click(await approveButton());
  expect((await screen.findByRole("alert")).textContent).toBe(t("chat.nodeMaybeCreated"));
  expect(screen.queryByRole("button", { name: t("preview.approve") })).toBeNull();
  expect(screen.queryByRole("button", { name: t("chat.reject") })).toBeNull();
  expect((screen.getByLabelText(t("chat.nodeNameLabel")) as HTMLInputElement).disabled).toBe(true);
  await screen.findByText(/Creating iteration Tailspin\\Release 2\\Sprint 7 may have gone through/);
  send("hm");
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]!.opts).toEqual({ recentRefs: [], invalidatePaths: true });
  expect(posts(fetchFn)).toHaveLength(1);
});

test("Discard during approval never writes", async () => {
  const fetchFn = vi.fn(async () => res(201, { identifier: "g" }));
  const real = await import("../api/node-writer");
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  // The writer loads slowly: Discard gets in before the POST.
  const loadNodeWriter = vi.fn(async () => {
    await gate;
    return real;
  });
  const { send } = setup({ fetchFn, loadNodeWriter });
  send("create sprint 7");
  fireEvent.click(await approveButton());
  await waitFor(() => expect(loadNodeWriter).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: t("chat.reject") }));
  await screen.findByText(t("chat.proposalRejected"));
  release();
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  expect(fetchFn).not.toHaveBeenCalled();
  expect(screen.getByText(t("chat.proposalRejected"))).toBeTruthy();
  expect(screen.queryByText(t("chat.nodeCreated"))).toBeNull();
});

test("the node was created but the team couldn't be updated: created with a notice", async () => {
  const fetchFn = vi.fn(async (url: string) => (url.includes("classificationnodes") ? res(201, { identifier: "g" }) : res(403)));
  const { send } = setup({ fetchFn, team: "T", proposal: { ...SPRINT, addToTeam: true } });
  send("create sprint 7");
  fireEvent.click(await approveButton());
  await screen.findByText(t("chat.nodeCreated"));
  expect(screen.getByText(/couldn't be added to the team's sprints/)).toBeTruthy();
});

test("an area shows neither dates nor a team checkbox", async () => {
  const { send } = setup({ fetchFn: vi.fn(), team: "T", proposal: { kind: "area", parentPath: "Tailspin", name: "Team Blue" } });
  send("create area");
  await approveButton();
  expect(screen.getByText(t("chat.nodeTitleArea"))).toBeTruthy();
  expect(screen.queryByLabelText(t("chat.nodeStartLabel"))).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

test("an invalid node suggestion from the stream becomes no card", async () => {
  const { send } = setup({ fetchFn: vi.fn(), proposal: { ...SPRINT, name: ".." } });
  send("create");
  await screen.findByText("create");
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByText(t("chat.nodeTitleIteration"))).toBeNull();
});
