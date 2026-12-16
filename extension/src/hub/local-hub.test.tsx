import { cleanup, render } from "@testing-library/preact";
import { afterEach, expect, test, vi } from "vitest";
import type { AppProps } from "./App";

const seen: Partial<AppProps>[] = [];
const entryProps: { framed?: boolean }[] = [];

vi.mock("./App", () => ({
  App: (props: AppProps) => {
    seen.push(props);
    return <p>the hub</p>;
  },
}));
vi.mock("./local-chat-entry", () => ({
  LocalChatEntry: ({ children, framed }: { children: (run: unknown) => unknown; framed?: boolean }) => {
    entryProps.push({ framed });
    return children(() => undefined);
  },
}));
vi.mock("../host", () => ({ currentProjectName: () => "Proj", extensionVersion: () => "1", getDataStore: vi.fn(), getToken: vi.fn(), pageAdoUrls: vi.fn() }));
vi.mock("../host-panel", () => ({ openTestStepsDialog: vi.fn() }));
vi.mock("../host-session", () => ({ currentOrg: () => ({ id: "o", name: "n" }), currentUser: () => ({ id: "u" }) }));

const { LocalHub } = await import("./local-hub");
type LocalHubProps = import("./local-hub").LocalHubProps;

afterEach(cleanup);

test("the question card is kept: it only renders, and its answer is the user's next message", () => {
  const questionCard = vi.fn();
  render(<LocalHub {...({ projectId: "p1", initialContext: "", onApproveProposal: vi.fn(), questionCard } as unknown as LocalHubProps)} />);
  expect(seen.at(-1)!.questionCard).toBe(questionCard);
});

test("creating a work item and the cards' paths are the local ones", () => {
  const backend = { loadPaths: vi.fn(), onCreateWorkItem: vi.fn() };
  render(<LocalHub {...({ projectId: "p1", initialContext: "", onApproveProposal: vi.fn(), ...backend } as unknown as LocalHubProps)} />);
  const props = seen.at(-1)!;
  expect(typeof props.onCreateWorkItem).toBe("function");
  expect(typeof props.loadPaths).toBe("function");
  expect(props.onCreateWorkItem).not.toBe(backend.onCreateWorkItem);
  expect(props.loadPaths).not.toBe(backend.loadPaths);
});

test("with the project off, a card's create is refused", async () => {
  render(<LocalHub {...({ projectId: "p1", initialContext: "", projectOff: true, onApproveProposal: vi.fn() } as unknown as LocalHubProps)} />);
  await expect(seen.at(-1)!.onCreateWorkItem!({ type: "Bug", title: "x" })).rejects.toThrow("not enabled for this project");
});

test("the suggestions are the local ones", () => {
  const backend = { suggestWorkItems: vi.fn(), suggestPeople: vi.fn() };
  render(<LocalHub {...({ projectId: "p1", initialContext: "", onApproveProposal: vi.fn(), ...backend } as unknown as LocalHubProps)} />);
  const props = seen.at(-1)!;
  expect(typeof props.suggestWorkItems).toBe("function");
  expect(typeof props.suggestPeople).toBe("function");
  expect(props.suggestWorkItems).not.toBe(backend.suggestWorkItems);
  expect(props.suggestPeople).not.toBe(backend.suggestPeople);
});

test("the hub frames the key screens, since it has no margin of its own around them", () => {
  render(<LocalHub {...({ projectId: "p1", initialContext: "", onApproveProposal: vi.fn() } as unknown as LocalHubProps)} />);
  expect(entryProps.at(-1)!.framed).toBe(true);
});
