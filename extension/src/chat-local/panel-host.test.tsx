import { cleanup, render } from "@testing-library/preact";
import { afterEach, expect, test, vi } from "vitest";
import type { LocalChatEntryProps } from "../hub/local-chat-entry";
import type { LocalPanelCalls } from "./panel-host";

const entries: LocalChatEntryProps[] = [];
const fakeRun = vi.fn();
vi.mock("../hub/local-chat-entry", () => ({
  LocalChatEntry: (p: LocalChatEntryProps) => {
    entries.push(p);
    return p.children(fakeRun);
  },
}));
const create = vi.fn(async () => ({ id: 9, url: "u", title: "t", type: "Bug" }));
const paths = vi.fn(async () => null);
vi.mock("./local-writes", () => ({ localCreateWorkItem: create, localProjectPaths: paths }));
vi.mock("../host", () => ({ currentProjectName: () => "Proj", getDataStore: vi.fn(async () => ({})), getToken: vi.fn(), pageAdoUrls: vi.fn() }));
vi.mock("../host-session", () => ({ currentOrg: () => ({ id: "o", name: "n" }), currentUser: () => ({ id: "u" }) }));
vi.mock("../settings/settings-store", () => ({ loadFieldRoles: vi.fn(async () => null) }));
vi.mock("../context/project-context-store", () => ({ loadProjectContext: vi.fn(async () => "") }));

const { LocalPanelChatGate } = await import("./panel-host");
const { LOCAL_CHAT_FEATURES } = await import("./local-chat");
const { pageAdoUrls } = await import("../host");

afterEach(() => {
  cleanup();
  entries.length = 0;
});

function mount() {
  let calls: LocalPanelCalls | undefined;
  render(
    <LocalPanelChatGate projectId="p1">
      {(c) => {
        calls = c;
        return <p>the chat</p>;
      }}
    </LocalPanelChatGate>,
  );
  return calls!;
}

test("the sidebar's chat runs in the browser, without the question card", () => {
  const calls = mount();
  expect(calls.run).toBe(fakeRun);
  expect(entries.at(-1)!.features).toEqual(LOCAL_CHAT_FEATURES);
  expect(entries.at(-1)!.features).not.toContain("ask-user");
  expect(entries.at(-1)!).toMatchObject({ projectId: "p1", projectName: "Proj", session: { org: { id: "o", name: "n" }, user: { id: "u" }, getAdoUrls: pageAdoUrls } });
});

test("a card's create and the pickers' paths are the local ones, for the sidebar's project", async () => {
  const calls = mount();
  await calls.onCreateWorkItem({ type: "Bug", title: "x" });
  expect(create).toHaveBeenCalledWith({ type: "Bug", title: "x", projectId: "p1" }, expect.objectContaining({ orgName: "n", orgId: "o", userId: "u", getAdoUrls: pageAdoUrls }));
  await calls.loadPaths("iteration");
  expect(paths).toHaveBeenCalledWith("p1", "iteration", expect.objectContaining({ orgName: "n" }));
  expect(typeof calls.suggestWorkItems).toBe("function");
  expect(typeof calls.suggestPeople).toBe("function");
});
