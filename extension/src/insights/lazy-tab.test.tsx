import { test, expect, vi, afterEach } from "vitest";

// The load error tests silence console.error (the failed chunk is logged); restored after each test.
afterEach(() => {
  vi.restoreAllMocks();
});
import { render, screen } from "@testing-library/preact";
import { lazyTab } from "./lazy-tab";
import { enInsightsPanel } from "../i18n/en-insights-panel";

test("shows loading text, then the component with its props; a loaded component is reused right away", async () => {
  const load = vi.fn(async () => (p: { x: string }) => <p>done:{p.x}</p>);
  const Tab = lazyTab(load);
  const { unmount } = render(<Tab x="a" />);
  screen.getByRole("status");
  await screen.findByText("done:a");
  unmount();
  render(<Tab x="b" />);
  screen.getByText("done:b");
  expect(load).toHaveBeenCalledTimes(1);
});

test("a load error shows as an alert", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const Tab = lazyTab(async () => Promise.reject(new Error("chunk")));
  render(<Tab />);
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load the chat");
});

test("other tabs use the plain tab's loading and failure lines", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const Tab = lazyTab(async () => Promise.reject(new Error("chunk")), "tab");
  render(<Tab />);
  screen.getByText(enInsightsPanel["sidebar.tabLoading"]);
  expect((await screen.findByRole("alert")).textContent).toBe(enInsightsPanel["sidebar.tabFailed"]);
});

test("the loading line is read when the tab renders, so a tab made before the translation loaded still translates", () => {
  const never = () => new Promise<() => null>(() => {});
  const Chat = lazyTab(never);
  const Other = lazyTab(never, "tab");
  globalThis.__bmStrings = { "insights-panel": { "insights.chatLoading": "Chat (sv)", "sidebar.tabLoading": "Tab (sv)" } };
  try {
    render(<Chat />);
    render(<Other />);
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toEqual(["Chat (sv)", "Tab (sv)"]);
  } finally {
    globalThis.__bmStrings = undefined;
  }
});
