import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/preact";
import { lazyCard } from "./lazy";

// Load errors are logged with the original error (troubleshooting); silence the console in the tests.
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("lazyCard", () => {
  test("lazyCard shows loading text and then the card", async () => {
    let resolve!: (m: {
      default: (p: { text: string }) => import("react").ReactElement;
    }) => void;
    const Lazy = lazyCard<{ text: string }>(
      () => new Promise((r) => (resolve = r)),
    );
    render(<Lazy text="The card" />);
    expect(screen.getByText("Loading…")).toBeTruthy();
    resolve({ default: ({ text }) => <p>{text}</p> });
    expect(await screen.findByText("The card")).toBeTruthy();
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  test("lazyCard on error shows Reload, which calls reload (a new import() would fail again)", async () => {
    const load = vi.fn().mockRejectedValue(new Error("network"));
    const reload = vi.fn();
    const Lazy = lazyCard<object>(load, reload);
    render(<Lazy />);
    expect(await screen.findByText("Couldn't load the card.")).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  test("with a fallback it's shown instead of the loading and error text (inline parts like source chips)", async () => {
    let resolve!: (m: { default: (p: { text: string }) => import("react").ReactElement }) => void;
    const Lazy = lazyCard<{ text: string }>(() => new Promise((r) => (resolve = r)), undefined, (p) => p.text);
    const { container } = render(<Lazy text="title" />);
    expect(container.textContent).toBe("title");
    expect(screen.queryByRole("status")).toBeNull();
    resolve({ default: ({ text }) => <b>{text}</b> });
    await waitFor(() => expect(container.querySelector("b")?.textContent).toBe("title"));

    const Failing = lazyCard<{ text: string }>(() => Promise.reject(new Error("network")), vi.fn(), (p) => p.text);
    const failed = render(<Failing text="just text" />);
    await new Promise((r) => setTimeout(r, 0));
    expect(failed.container.textContent).toBe("just text");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

test("preload: an instance mounted afterwards shows directly, without loading text or fallback", async () => {
  const load = vi.fn().mockResolvedValue({ default: ({ text }: { text: string }) => <b>{text}</b> });
  const Lazy = lazyCard<{ text: string }>(load, undefined, () => "fallback");
  await Lazy.preload();
  const { container } = render(<Lazy text="done" />);
  expect(container.innerHTML).toBe("<b>done</b>");
  expect(load).toHaveBeenCalledTimes(1);
});

test("preload: a load error is swallowed, and the instance shows its fallback", async () => {
  const Lazy = lazyCard<{ text: string }>(() => Promise.reject(new Error("network")), vi.fn(), (p) => p.text);
  await expect(Lazy.preload()).resolves.toBeUndefined();
  const { container } = render(<Lazy text="just text" />);
  await new Promise((r) => setTimeout(r, 0));
  expect(container.textContent).toBe("just text");
});

test("lazyCard logs the original error when the part can't be loaded", async () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  const boom = new TypeError("Failed to fetch dynamically imported module");
  const Card = lazyCard<object>(() => Promise.reject(boom));
  render(<Card />);
  await screen.findByRole("alert");
  expect(spy.mock.calls.some((c) => c.includes(boom))).toBe(true);
  spy.mockRestore();
});

test("an instance rendered before another load finished, whose effect runs after it, still shows the card", async () => {
  const { render: preactRender } = await import("preact");
  let resolve!: (m: { default: (p: { text: string }) => import("react").ReactElement }) => void;
  const pending = new Promise<{ default: (p: { text: string }) => import("react").ReactElement }>((r) => (resolve = r));
  const load = vi.fn(() => pending);
  const Lazy = lazyCard<{ text: string }>(load, undefined, () => "fallback");
  const preloading = Lazy.preload();
  const root = document.createElement("div");
  // Plain render: the effect is scheduled after paint, not flushed now.
  preactRender(<Lazy text="the card" />, root);
  expect(root.textContent).toBe("fallback");
  resolve({ default: ({ text }) => <b>{text}</b> });
  await preloading;
  await waitFor(() => expect(root.querySelector("b")?.textContent).toBe("the card"));
  preactRender(null, root);
});
