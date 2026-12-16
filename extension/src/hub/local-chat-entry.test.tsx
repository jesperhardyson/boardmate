import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, expect, test } from "vitest";
import type { ChatRequest, SseChunk } from "@boardmate/shared";
import { createConnectionStore } from "../ai-connection/connection-store";
import { fakeData } from "../ai-connection/connection.test";
import type { LocalChatDeps } from "../chat-local/local-chat";
import { CONNECTION } from "../i18n/en-connection";
import { LocalChatEntry, type LocalChatEntryProps } from "./local-chat-entry";

afterEach(cleanup);

const shared = { provider: "openrouter", model: "m1", apiKey: "shared-key" };
const getAdoUrls: LocalChatDeps["getAdoUrls"] = async () => null;

function setup(over: Partial<LocalChatEntryProps> = {}) {
  const store = createConnectionStore(fakeData());
  const calls: { req: ChatRequest; deps: LocalChatDeps }[] = [];
  const stream = (req: ChatRequest, deps: LocalChatDeps): AsyncIterable<SseChunk> => {
    calls.push({ req, deps });
    return (async function* () {
      yield { type: "done" } as SseChunk;
    })();
  };
  const runs: Parameters<LocalChatEntryProps["children"]>[0][] = [];
  const props: LocalChatEntryProps = {
    store,
    stream,
    projectId: "p1",
    projectName: "Proj",
    session: { getToken: async () => "t", getAdoUrls, org: { id: "o1", name: "my-org" }, user: { id: "u1", displayName: "A User" } },
    readers: {
      readProjectContext: async () => "",
      readFieldRoles: async () => null,
      readCapabilities: async () => ({ wiki: true, adoDocs: false, repoDocs: false }),
      readCodeSettings: async () => ({ enabled: false, repos: "all", pullRequests: true, files: true, diff: false }),
    },
    children: (run) => {
      runs.push(run);
      return <p>the chat</p>;
    },
    ...over,
  };
  return { store, calls, runs, props };
}

test("with no connection it shows the key form and no chat", async () => {
  const { props } = setup();
  render(<LocalChatEntry {...props} />);
  expect(await screen.findByLabelText(/API key/)).toBeTruthy();
  expect(screen.queryByText("the chat")).toBeNull();
});

test("a new shared key shows the card, and the chat appears after accepting", async () => {
  const { props, store } = setup();
  await store.writeShared(shared);
  render(<LocalChatEntry {...props} />);
  expect(await screen.findByRole("heading", { name: "Confirm the AI setting" })).toBeTruthy();
  expect(screen.queryByText("the chat")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Use this setting and send" }));
  expect(await screen.findByText("the chat")).toBeTruthy();
});

test("declining keeps the chat off and says so", async () => {
  const { props, store } = setup();
  await store.writeShared(shared);
  render(<LocalChatEntry {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Don't send" }));
  expect(await screen.findByText(CONNECTION.chatOff)).toBeTruthy();
  expect(screen.queryByText("the chat")).toBeNull();
  expect(await store.readConfirmed()).toBeNull();
});

test("a shared key changed between hub loads shows the changed card on the next load", async () => {
  const { props, store } = setup();
  await store.writeShared(shared);
  const first = render(<LocalChatEntry {...props} />);
  fireEvent.click(await first.findByRole("button", { name: "Use this setting and send" }));
  await first.findByText("the chat");
  first.unmount();

  await store.writeShared({ ...shared, apiKey: "other-key" });
  render(<LocalChatEntry {...props} />);
  expect(await screen.findByRole("heading", { name: "The AI setting has changed" })).toBeTruthy();
  expect(screen.queryByText("the chat")).toBeNull();
});

test("run sends the turn with the connection and the session", async () => {
  const { props, store, calls, runs } = setup();
  await store.writePersonal({ provider: "openrouter", model: "own-model", apiKey: "own" });
  render(<LocalChatEntry {...props} />);
  await screen.findByText("the chat");
  const signal = new AbortController().signal;
  for await (const _ of runs.at(-1)!([{ role: "user", content: "Hi" }], signal, { recentRefs: [] })) void _;
  await waitFor(() => expect(calls).toHaveLength(1));
  const { req, deps } = calls[0]!;
  expect(req).toMatchObject({ projectId: "p1", projectName: "Proj", messages: [{ role: "user", content: "Hi" }], recentRefs: [] });
  expect(deps.connection).toMatchObject({ source: "personal", model: "own-model" });
  expect(deps).toMatchObject({ orgName: "my-org", orgId: "o1", user: { id: "u1" }, signal });
  expect(deps.getAdoUrls).toBe(getAdoUrls);
});

test("the line says where content goes", async () => {
  const { props, store } = setup();
  await store.writePersonal({ provider: "openrouter", model: "m", apiKey: "own" });
  render(<LocalChatEntry {...props} />);
  expect(await screen.findByText("Content is sent to OpenRouter with your personal key.")).toBeTruthy();
});

test("a turn after a new iteration or area asks for the paths again", async () => {
  const { props, store, calls, runs } = setup();
  await store.writePersonal({ provider: "openrouter", model: "own-model", apiKey: "own" });
  render(<LocalChatEntry {...props} />);
  await screen.findByText("the chat");
  for await (const _ of runs.at(-1)!([{ role: "user", content: "Hi" }], new AbortController().signal, { recentRefs: [], invalidatePaths: true })) void _;
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]!.req.invalidatePaths).toBe(true);
  expect(calls[0]!.deps.readFieldRoles).toBe(props.readers.readFieldRoles);
  expect(calls[0]!.deps.readCodeSettings).toBe(props.readers.readCodeSettings);
});

test("the hub's turn asks for the question card; the sidebar's sends its features, Help me and the selection", async () => {
  const { props, store, calls, runs } = setup();
  await store.writePersonal({ provider: "openrouter", model: "own-model", apiKey: "own" });
  const hub = render(<LocalChatEntry {...props} />);
  await hub.findByText("the chat");
  for await (const _ of runs.at(-1)!([{ role: "user", content: "Hi" }], new AbortController().signal, { recentRefs: [] })) void _;
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]!.req.clientFeatures).toContain("ask-user");
  hub.unmount();

  render(<LocalChatEntry {...props} features={["item-card"]} />);
  await screen.findByText("the chat");
  const help = { ruleId: "r1", title: "t", detail: "d" } as never;
  const selectedItems = [{ id: 1, title: "A", type: "Bug" }, { id: 2, title: "B", type: "Task" }];
  for await (const _ of runs.at(-1)!([{ role: "user", content: "Hi" }], new AbortController().signal, { recentRefs: [], insightsHelp: help, selectedItems })) void _;
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[1]!.req).toMatchObject({ clientFeatures: ["item-card"], insightsHelp: help, selectedItems });
});
