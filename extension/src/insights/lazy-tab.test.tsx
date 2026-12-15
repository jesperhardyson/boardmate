import { test, expect, vi, afterEach } from "vitest";

// The load error tests silence console.error (the failed chunk is logged); restored after each test.
afterEach(() => {
  vi.restoreAllMocks();
});
import { render, screen } from "@testing-library/preact";
import { lazyTab } from "./lazy-tab";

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

test("other tabs pass their own loading and failure lines", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const Tab = lazyTab(async () => Promise.reject(new Error("chunk")), { loading: "Loading Break down …", failed: "Couldn't load Break down." });
  render(<Tab />);
  screen.getByText("Loading Break down …");
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't load Break down.");
});
