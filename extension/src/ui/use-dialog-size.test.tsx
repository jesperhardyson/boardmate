import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor } from "@testing-library/preact";
import { render as mount } from "preact";
import { useRef, useState } from "preact/hooks";
import * as SDK from "azure-devops-extension-sdk";
import { dialogSize, useDialogSize } from "./use-dialog-size";
import { DialogFrame } from "./DialogFrame";

vi.mock("azure-devops-extension-sdk", () => ({ resize: vi.fn() }));

test("the width is 1,000 px but at most 90% of the screen's width", () => {
  expect(dialogSize(300, { width: 1920, height: 1080 }).width).toBe(1000);
  expect(dialogSize(300, { width: 800, height: 1080 }).width).toBe(720);
});

test("the height follows the content but at most 85% of the screen's height; longer content scrolls in the dialog", () => {
  expect(dialogSize(500, { width: 1920, height: 1000 }).height).toBe(500);
  expect(dialogSize(2400, { width: 1920, height: 1000 }).height).toBe(850);
});

test("short content still gets a reasonable minimum height, and without screen dimensions fixed fallbacks are used", () => {
  expect(dialogSize(40, { width: 1920, height: 1000 }).height).toBe(240);
  expect(dialogSize(5000, { width: 0, height: 0 })).toEqual({
    width: 1000,
    height: 720,
  });
});

// --- The hook: measures the content and asks the host for the size, again when the content grows ---

let height = 300;
let rectSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.mocked(SDK.resize).mockClear();
  height = 300;
  vi.stubGlobal("ResizeObserver", undefined);
  vi.stubGlobal("screen", { availWidth: 1920, availHeight: 1000 });
  rectSpy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const h = this.classList?.contains("content") ? height : 0;
    return {
      top: 0,
      bottom: h,
      left: 0,
      right: 0,
      width: 0,
      height: h,
      x: 0,
      y: 0,
      toJSON() {},
    };
  });
});
afterEach(() => {
  rectSpy.mockRestore();
  vi.unstubAllGlobals();
});

let grow: () => void = () => {};
function Dialog() {
  const ref = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(1);
  grow = () => setRows((n) => n + 1);
  useDialogSize(ref);
  return (
    <div className="content" ref={ref}>
      {Array.from({ length: rows }, (_, i) => (
        <p key={i}>row {i}</p>
      ))}
    </div>
  );
}

const lastCall = () => vi.mocked(SDK.resize).mock.calls.at(-1);

test("asks the host for the dialog's size right away, and measures again when async content (the AI analysis) arrives", async () => {
  render(<Dialog />);
  expect(lastCall()).toEqual([1000, 300]);
  height = 2000;
  grow();
  await waitFor(() => expect(lastCall()).toEqual([1000, 850]));
});

test("the same size isn't requested over and over", async () => {
  render(<Dialog />);
  grow();
  await new Promise((r) => setTimeout(r, 0));
  expect(vi.mocked(SDK.resize)).toHaveBeenCalledTimes(1);
});

// --- DialogFrame: the frame the Insights and Test questions dialogs use ---

test("DialogFrame: the content sits in a scroll container, and its natural height is requested as the dialog's size", () => {
  const { container } = render(
    <DialogFrame>
      <p className="content">content</p>
    </DialogFrame>,
  );
  expect(container.querySelector(".dialog-scroll")?.textContent).toBe("content");
  // The measured element is the scroll container's child (jsdom has no layout: height 0 → the minimum height).

  expect(lastCall()).toEqual([1000, 240]);
});

// The dialog entries mount with preact's render() (no act()), where a useEffect runs on a deferred timer that can
// outlive the dialog (and a test's SDK mock). The size must be requested during mount and nothing may run after unmount.
test("the first size request happens during mount, not on a deferred timer, and nothing is requested after unmount", async () => {
  const root = document.body.appendChild(document.createElement("div"));
  mount(<Dialog />, root);
  expect(vi.mocked(SDK.resize)).toHaveBeenCalledTimes(1);
  mount(null, root);
  root.remove();
  height = 2000;
  await new Promise((r) => setTimeout(r, 150)); // longer than preact's 100 ms after-paint fallback timer
  expect(vi.mocked(SDK.resize)).toHaveBeenCalledTimes(1);
});

// --- The host caps the dialog at its window (narrower than the screen): the iframe must follow, or the right part
// (the Suggested column, the footer) is cut off. The visible width comes from an IntersectionObserver, which sees the
// host's clipping even across origins. ---

test("a visible width narrower than the request caps the width (never below a readable minimum)", () => {
  expect(dialogSize(300, { width: 1920, height: 1000 }, 560).width).toBe(560);
  expect(dialogSize(300, { width: 1920, height: 1000 }, 1400).width).toBe(1000);
  expect(dialogSize(300, { width: 1920, height: 1000 }, 120).width).toBe(320);
});

test("when the host shows less than the requested width, the dialog asks again for the visible width", () => {
  let report: ((entries: { intersectionRect: { width: number } }[]) => void) | undefined;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: typeof report) {
        report = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
  // The iframe gets the width it asks for (jsdom's innerWidth would otherwise stay put).
  const setInner = (w: number) => Object.defineProperty(window, "innerWidth", { value: w, configurable: true });
  setInner(1000);
  vi.mocked(SDK.resize).mockImplementation((w?: number) => void setInner(w ?? 1000));
  render(<Dialog />);
  expect(lastCall()).toEqual([1000, 300]);
  // The iframe sits after the host's 20 px content padding on the left; the visible part reaches the dialog's right edge,
  // so the same 20 px comes off on the right too (symmetric margins, nothing flush against the edge).
  report?.([{ intersectionRect: { width: 572.4 } }]);
  expect(lastCall()).toEqual([552, 300]);
  // Fully visible (or not laid out yet: width 0) changes nothing.
  report?.([{ intersectionRect: { width: 0 } }]);
  expect(lastCall()).toEqual([552, 300]);
  // Once it fits, the full width is visible and nothing shrinks further.
  report?.([{ intersectionRect: { width: 552 } }]);
  expect(lastCall()).toEqual([552, 300]);
  // The host keeps clipping its own padding (about the gutter) whatever the width: that must never shrink again —
  // it used to run away down to the minimum width (live 2026-10-28: tall, very narrow dialogs).
  report?.([{ intersectionRect: { width: 532 } }]);
  report?.([{ intersectionRect: { width: 400 } }]);
  expect(lastCall()).toEqual([552, 300]);
  vi.mocked(SDK.resize).mockReset();
  setInner(1024);
});

test("a clip no larger than the host's padding is not a narrow window: the full width stays", () => {
  let report: ((entries: { intersectionRect: { width: number } }[]) => void) | undefined;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: typeof report) {
        report = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(window, "innerWidth", { value: 1000, configurable: true });
  render(<Dialog />);
  report?.([{ intersectionRect: { width: 965 } }]);
  expect(lastCall()).toEqual([1000, 300]);
});

test("reports from before the host applied the requested width are ignored; the check runs again when the iframe is resized", () => {
  let report: ((entries: { intersectionRect: { width: number } }[]) => void) | undefined;
  const observe = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: typeof report) {
        report = cb;
      }
      observe = observe;
      unobserve() {}
      disconnect() {}
    },
  );
  // The host's default iframe width before our request takes effect (live 2026-10-28: this capped dialogs at ~420 px).
  Object.defineProperty(window, "innerWidth", { value: 600, configurable: true });
  render(<Dialog />);
  expect(lastCall()).toEqual([1000, 300]);
  report?.([{ intersectionRect: { width: 440 } }]);
  expect(lastCall()).toEqual([1000, 300]);
  // The host applies 1000: the iframe's resize re-observes, and the fresh report is judged.
  Object.defineProperty(window, "innerWidth", { value: 1000, configurable: true });
  window.dispatchEvent(new Event("resize"));
  expect(observe.mock.calls.length).toBeGreaterThanOrEqual(2);
  report?.([{ intersectionRect: { width: 1000 } }]);
  expect(lastCall()).toEqual([1000, 300]);
});

test("DialogFrame in a side panel asks for no size (the host sizes panels)", () => {
  render(
    <DialogFrame panel>
      <p className="content">content</p>
    </DialogFrame>,
  );
  expect(vi.mocked(SDK.resize)).not.toHaveBeenCalled();
});
