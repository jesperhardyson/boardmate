import { test, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import type { ChatTurn, SseChunk } from "@boardmate/shared";
import type { PanelRunExtras } from "./PanelChat";

// The whole chain in the chat tab: ConnectedPanelChat → PanelChat → ChatPanel, with real write paths
// (ado-access → remote-field-writer), the AI connection's gate stubbed and fetch stubbed.

type Request = PanelRunExtras & { messages: ChatTurn[] };
const requests: Request[] = [];
const reply = vi.fn(async function* (): AsyncIterable<SseChunk> {
  yield { type: "proposal", proposal: { workItemId: 3, field: "System.Title", newValue: "New title" } };
  yield { type: "delta", text: "Here's a suggestion." };
  yield { type: "done" };
});
vi.mock("../chat-local/panel-host", () => ({
  LocalPanelChatGate: ({ children }: { children: (calls: unknown) => unknown }) =>
    children({
      run: (messages: ChatTurn[], _signal: AbortSignal, extras?: PanelRunExtras) => {
        requests.push({ ...extras, messages } as Request);
        return reply();
      },
      onCreateWorkItem: vi.fn(),
      loadPaths: async () => null,
      suggestWorkItems: async () => [],
      suggestPeople: async () => [],
    }),
}));
vi.mock("../host", () => ({
  adoOrgBaseUrl: async () => "https://ado/coll",
  currentProjectName: () => "Project",
  currentUserName: () => "Svensson, Anna",
  getToken: async () => "tok",
  getProjectSettingsUrl: (org: string | undefined) => (org ? `${org}/p1/_settings/x.settings-hub` : ""),
  pathUrl: () => undefined,
  workItemUrl: (org: string, p: string, id: number) => `${org}/${p}/_workitems/edit/${id}`,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  requests.length = 0;
});

const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;

test("chat tab: the work item first in the request, the context pill, and an approved write reloads the form", async () => {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") return json({ id: 3, rev: 6, fields: { "System.Title": "New title", "System.WorkItemType": "User Story", "System.State": "New" } });
    return json({ id: 3, rev: 5, fields: { "System.Title": "Filter the list" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  const onItemChanged = vi.fn(async () => "refreshed");
  const onItemWritten = vi.fn();
  const { ConnectedPanelChat } = await import("./panel-chat-entry");
  render(
    <ConnectedPanelChat
      cfg={{ projectId: "p1", workItemId: 3, title: "Filter the list", type: "User Story", onItemChanged, related: { parentId: 1, children: 2 } }}
      orgUrl="https://ado/coll"
      ask={{ text: "Change the title", seq: 1 }}
      onItemWritten={onItemWritten}
    />,
  );
  await screen.findByText("Context: #3, its parent #1 and 2 children");

  await screen.findByText("Here's a suggestion.");
  expect(requests[0].recentRefs?.[0]).toEqual({ id: 3, title: "Filter the list", type: "User Story" });

  fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
  await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === "PATCH")).toBe(true));
  await waitFor(() => expect(onItemWritten).toHaveBeenCalled());
  await screen.findByText("The work item changed, and the form is updated.");
  expect(onItemChanged).toHaveBeenCalledTimes(1);
});

test("Help me: the request carries insightsHelp, and an approved write marks the analysis as stale", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return json({ id: 3, rev: 6, fields: { "System.Title": "New title", "System.WorkItemType": "User Story", "System.State": "New" } });
      return json({ id: 3, rev: 5, fields: { "System.Title": "Filter the list" } });
    }),
  );
  const onItemWritten = vi.fn();
  const help = { check: "error-cases", workItemId: 3, title: "Error cases missing", detail: "Only the happy path." } as const;
  const { ConnectedPanelChat } = await import("./panel-chat-entry");
  render(
    <ConnectedPanelChat
      cfg={{ projectId: "p1", workItemId: 3, title: "Filter the list", type: "User Story" }}
      orgUrl="https://ado/coll"
      ask={{ text: 'Help me fix "Error cases missing" in #3', seq: 1, help }}
      onItemWritten={onItemWritten}
    />,
  );
  await screen.findByText("Here's a suggestion.");
  expect(requests[0].insightsHelp).toEqual(help);
  expect(requests[0].messages.at(-1)?.content).toBe('Help me fix "Error cases missing" in #3');
  fireEvent.click(await screen.findByRole("button", { name: "Apply" }));
  await waitFor(() => expect(onItemWritten).toHaveBeenCalled());
});

test("chat tab, off for the project: the notice with the settings link, the input and the starters greyed out, nothing sent", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ relations: [] })));
  const { OFF_TITLE } = await import("../i18n/en-project-off");
  const { ConnectedPanelChat } = await import("./panel-chat-entry");
  render(
    <ConnectedPanelChat
      cfg={{ projectId: "p1", workItemId: 3, title: "Filter the list" }}
      orgUrl="https://ado/coll"
      ask={{ text: "Change the title", seq: 1 }}
      off
    />,
  );
  await screen.findByText(OFF_TITLE);
  expect((screen.getByRole("link", { name: "Open project settings" }) as HTMLAnchorElement).href).toBe("https://ado/coll/p1/_settings/x.settings-hub");
  expect((document.querySelector(".chat-input-row textarea") as HTMLTextAreaElement).disabled).toBe(true);
  for (const b of document.querySelectorAll<HTMLButtonElement>(".starter-chip")) expect(b.disabled).toBe(true);
  expect(requests).toEqual([]);
});

test("several selected work items (M3): the request carries them as selectedItems", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({})));
  const selection = [50, 52].map((id) => ({ id, title: `Item ${id}`, type: "User Story" }));
  const { ConnectedPanelChat } = await import("./panel-chat-entry");
  render(
    <ConnectedPanelChat
      cfg={{ projectId: "p1", workItemId: 50, title: "Item 50", selection, boardNotice: true }}
      orgUrl="https://ado/coll"
      ask={{ text: "Compare #50 and #52", seq: 1 }}
    />,
  );
  await screen.findByText("Here's a suggestion.");
  expect(requests[0].selectedItems).toEqual(selection);
});

test("the sidebar announces the reach and insight cards and shows them (the same lazy cards as the hub)", async () => {
  reply.mockImplementationOnce(async function* (): AsyncIterable<SseChunk> {
    yield { type: "comment-proposal", commentProposal: { workItemId: 3, text: "Looks good", mentions: [] } };
    yield { type: "delta", text: "Drafted." };
    yield { type: "done" };
  });
  const { ConnectedPanelChat } = await import("./panel-chat-entry");
  render(<ConnectedPanelChat cfg={{ projectId: "p1", workItemId: 3, title: "Filter the list" }} orgUrl="https://ado/coll" ask={{ text: "Comment on it", seq: 1 }} />);
  await screen.findByText("Drafted.");
  expect(await screen.findByText("Comment on")).toBeTruthy();
});
