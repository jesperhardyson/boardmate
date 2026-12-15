import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, screen, waitFor } from "@testing-library/preact";
import * as SDK from "azure-devops-extension-sdk";
import { useAutoResize } from "./use-auto-resize";
import { PromptLibrary, type PromptLibraryTemplate } from "../prompts/PromptLibrary";

vi.mock("azure-devops-extension-sdk", () => ({ resize: vi.fn() }));

const templates: PromptLibraryTemplate[] = [
  { id: "a", feature: "description", title: "Alpha", description: "d", provenance: "standard" },
];

function Panel() {
  useAutoResize();
  return <PromptLibrary templates={templates} onSelect={() => {}} />;
}

let rectSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.mocked(SDK.resize).mockClear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  // jsdom has no layout: the menu "sits" 300 px down and is 120 px tall.
  rectSpy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const menu = this.classList?.contains("more-menu");
    const wrap = this.classList?.contains("more-wrap");
    return { top: menu ? 180 : wrap ? 150 : 0, bottom: menu ? 300 : 40, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} };
  });
});
afterEach(() => {
  rectSpy.mockRestore();
  window.innerHeight = 768;
  vi.unstubAllGlobals();
});

const lastHeight = () => {
  const calls = vi.mocked(SDK.resize).mock.calls;
  return calls[calls.length - 1]?.[1];
};

test("when the More actions menu opens, the iframe gets at least the height to the menu's bottom edge + 8 px", async () => {
  render(<Panel />);
  expect(lastHeight()).toBeUndefined(); // closed menu → the host's normal measurement
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  await waitFor(() => expect(lastHeight()).toBeGreaterThanOrEqual(308));
});

test("when the menu closes, the panel shrinks back (resize without a fixed height)"
, async () => {
  render(<Panel />);
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  await waitFor(() => expect(lastHeight()).toBeGreaterThanOrEqual(308));
  fireEvent.keyDown(document.body, { key: "Escape" });
  await waitFor(() => expect(lastHeight()).toBeUndefined());
});

test("when the host doesn't grow the iframe (the group sits low on the form), the menu opens upwards and scrolls; it relaxes when the iframe grows", async () => {
  // 250 px tall frame: 62 px under the menu's top, 142 px above the button.
  window.innerHeight = 250;
  render(<Panel />);
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  // The host is still asked for the full height (it may grant it).
  await waitFor(() => expect(lastHeight()).toBeGreaterThanOrEqual(308));
  const menu = document.querySelector(".more-menu") as HTMLElement;
  await waitFor(() => expect(menu.classList.contains("is-up")).toBe(true));
  expect(menu.style.maxHeight).toBe("138px");
  expect(menu.style.overflowY).toBe("auto");
  // The host grew the frame: the menu opens downwards again, without a cap.
  window.innerHeight = 800;
  fireEvent(window, new Event("resize"));
  expect(menu.classList.contains("is-up")).toBe(false);
  expect(menu.style.maxHeight).toBe("");
  expect(menu.style.overflowY).toBe("");
});

test("with little room above too, the menu stays below the button and scrolls within the room it has", async () => {
  rectSpy.mockImplementation(function (this: Element) {
    const menu = this.classList?.contains("more-menu");
    return { top: menu ? 40 : 0, bottom: menu ? 300 : 30, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} };
  });
  window.innerHeight = 200;
  render(<Panel />);
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  const menu = await waitFor(() => document.querySelector(".more-menu") as HTMLElement);
  await waitFor(() => expect(menu.style.maxHeight).toBe("152px"));
  expect(menu.classList.contains("is-up")).toBe(false);
});
