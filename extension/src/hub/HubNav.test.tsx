import { test, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/preact";
import { HubNav, COLLAPSED_KEY, type HubNavItem } from "./HubNav";

const ITEMS: HubNavItem[] = [
  { id: "chat", icon: null, title: "Chat", description: "Ask about the project" },
  { id: "context", icon: null, title: "Project context", description: "Rules for the assistant" },
  { id: "stats", icon: null, title: "Usage", description: "Usage and models" },
];
const LINKS = [
  { href: "https://ado/p/_settings/x?tab=templates", label: "Prompt templates", icon: null },
  { href: "https://ado/p/_settings/x", label: "Settings", icon: null },
];

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

function renderNav(onSelect = vi.fn(), active = "chat") {
  render(
    <HubNav items={ITEMS} active={active} onSelect={onSelect} links={LINKS}>
      <button type="button">Content</button>
    </HubNav>,
  );
  return onSelect;
}

test("the menu is a nav; the active item has aria-current and a selection calls onSelect", () => {
  const onSelect = renderNav();
  const nav = screen.getByRole("navigation", { name: "Hub menu" });
  expect(nav).toBeTruthy();
  expect(screen.getByRole("button", { name: /Chat/ }).getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("button", { name: /Usage/ }).getAttribute("aria-current")).toBeNull();
  screen.getByText("Usage and models");
  fireEvent.click(screen.getByRole("button", { name: /Usage/ }));
  expect(onSelect).toHaveBeenCalledWith("stats");
});

test("the links are in the same group as the views (after them); only Collapse stays at the bottom", () => {
  renderNav();
  const list = screen.getByRole("navigation").querySelector(".hub-nav-list") as HTMLElement;
  const names = [...list.querySelectorAll("li")].map((li) => li.textContent);
  expect(names).toEqual([
    "ChatAsk about the project",
    "Project contextRules for the assistant",
    "UsageUsage and models",
    "Prompt templates↗",
    "Settings↗",
  ]);
  expect(list.contains(screen.getByRole("button", { name: "Collapse menu" }))).toBe(false);
});

test("collapsed: the links in the group show only an icon but keep name and tooltip", () => {
  localStorage.setItem(COLLAPSED_KEY, "1");
  renderNav();
  const link = screen.getByRole("link", { name: "Prompt templates (opens in a new tab)" });
  expect(link.getAttribute("title")).toBe("Prompt templates (opens in a new tab)");
  expect(link.textContent).toBe("");
});

test("the links have the right URL and open in a new tab (the chat stays), marked with ↗", () => {
  renderNav();
  const templates = screen.getByRole("link", { name: "Prompt templates (opens in a new tab)" });
  expect(templates.getAttribute("href")).toBe("https://ado/p/_settings/x?tab=templates");
  expect(templates.getAttribute("target")).toBe("_blank");
  expect(templates.getAttribute("rel")).toContain("noopener");
  expect(templates.textContent).toContain("↗");
  expect(screen.getByRole("link", { name: "Settings (opens in a new tab)" }).getAttribute("href")).toBe("https://ado/p/_settings/x");
});

test("the collapsed state is saved to and read from localStorage", () => {
  renderNav();
  fireEvent.click(screen.getByRole("button", { name: "Collapse menu" }));
  expect(localStorage.getItem(COLLAPSED_KEY)).toBe("1");
  expect(screen.getByRole("navigation").classList.contains("is-collapsed")).toBe(true);
  // The titles stay for screen readers (aria-label), the descriptions are hidden.
  expect(screen.queryByText("Usage and models")).toBeNull();
  expect(screen.getByRole("button", { name: /Usage/ })).toBeTruthy();
});

test("a saved collapsed state applies on start; Expand saves expanded", () => {
  localStorage.setItem(COLLAPSED_KEY, "1");
  renderNav();
  expect(screen.getByRole("navigation").classList.contains("is-collapsed")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Expand menu" }));
  expect(localStorage.getItem(COLLAPSED_KEY)).toBe("0");
});

test("a throwing localStorage gives the expanded state and doesn't crash on save", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  renderNav();
  expect(screen.getByRole("navigation").classList.contains("is-collapsed")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Collapse menu" }));
  expect(screen.getByRole("navigation").classList.contains("is-collapsed")).toBe(true);
});

test("narrow width: Menu expands the menu on top and makes the content inert; Escape closes and focus returns to the button", () => {
  renderNav();
  const toggle = screen.getByRole("button", { name: "Menu" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  const content = screen.getByText("Content").closest(".hub-content") as HTMLElement;
  expect(content.hasAttribute("inert")).toBe(true);
  fireEvent.keyDown(screen.getByRole("button", { name: /Usage/ }), { key: "Escape" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(content.hasAttribute("inert")).toBe(false);
  expect(document.activeElement).toBe(toggle);
});

test("narrow width: a selection closes the menu and leaves focus on the button", () => {
  const onSelect = renderNav();
  const toggle = screen.getByRole("button", { name: "Menu" });
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("button", { name: /Project context/ }));
  expect(onSelect).toHaveBeenCalledWith("context");
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(toggle);
});

test("without an expanded menu, Escape doesn't take focus", () => {
  renderNav();
  const content = screen.getByText("Content");
  content.focus();
  fireEvent.keyDown(content, { key: "Escape" });
  expect(document.activeElement).toBe(content);
});

test("narrow width: if the window gets wider while the menu is expanded, it closes and the content is no longer inert", () => {
  let listener: ((e: { matches: boolean }) => void) | undefined;
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: true,
      addEventListener: (_t: string, l: (e: { matches: boolean }) => void) => (listener = l),
      removeEventListener: vi.fn(),
    })),
  );
  try {
    renderNav();
    const toggle = screen.getByRole("button", { name: "Menu" });
    fireEvent.click(toggle);
    const content = screen.getByText("Content").closest(".hub-content") as HTMLElement;
    expect(content.hasAttribute("inert")).toBe(true);
    act(() => listener?.({ matches: false }));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(content.hasAttribute("inert")).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("narrow width: Escape right after clicking Menu (focus on the button) closes the menu", () => {
  renderNav();
  const toggle = screen.getByRole("button", { name: "Menu" });
  toggle.focus();
  fireEvent.click(toggle);
  fireEvent.keyDown(toggle, { key: "Escape" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(toggle);
});

test("Send feedback sits after the links and calls onFeedback; collapsed it keeps its name; hidden without onFeedback", () => {
  const onFeedback = vi.fn();
  const { unmount } = render(
    <HubNav items={ITEMS} active="chat" onSelect={vi.fn()} links={LINKS} onFeedback={onFeedback}>
      <p>Content</p>
    </HubNav>,
  );
  const btn = screen.getByRole("button", { name: "Send feedback" });
  const items = Array.from(screen.getByRole("navigation").querySelectorAll("li"));
  expect(items.at(-1)!.contains(btn)).toBe(true);
  fireEvent.click(btn);
  expect(onFeedback).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Collapse menu" }));
  expect(screen.getByRole("button", { name: "Send feedback" }).getAttribute("title")).toBe("Send feedback");
  unmount();
  renderNav();
  expect(screen.queryByRole("button", { name: "Send feedback" })).toBeNull();
});
