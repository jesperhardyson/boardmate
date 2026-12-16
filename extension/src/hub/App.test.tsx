import { test, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/preact";
import type { SseChunk } from "@boardmate/shared";
import { App } from "./App";
import { chatStore } from "../chat/chat-persistence";
import { t } from "../i18n/en-chat-lazy";

afterEach(() => sessionStorage.clear());

/** Selects a view in the hub menu. */
function go(title: string) {
  fireEvent.click(within(screen.getByRole("navigation", { name: "Hub menu" })).getByRole("button", { name: new RegExp(`^${title}`) }));
}

function noopChat() {
  return (async function* () {})();
}

function baseProps() {
  return {
    projectId: "p1",
    initialContext: "",
    run: noopChat,
    onApproveProposal: vi.fn(),
    onSaveContext: vi.fn(),
    loadStats: vi.fn(async () => Promise.reject(new Error("not in test"))),
    onExportCsv: vi.fn(),
    settingsUrl: "https://dev.azure.com/org/p1/_settings/pub.ext.settings-hub",
    chatStore,
  };
}

test("the Project context tab shows initialText on start", async () => {
  render(<App {...baseProps()} initialContext="existing context" />);
  go("Project context");
  const textarea = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
  expect(textarea.value).toBe("existing context");
});

test("after a successful save the new value shows even after navigating away and back", async () => {
  const onSaveContext = vi.fn(async () => {});
  render(<App {...baseProps()} onSaveContext={onSaveContext} />);
  go("Project context");
  fireEvent.input(await screen.findByRole("textbox"), { target: { value: "new context" } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(onSaveContext).toHaveBeenCalledWith("new context"));
  await screen.findByText("Saved ✓");

  // Navigate away and back — the tab unmounts/remounts.
  go("Chat");
  go("Project context");

  const textarea = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
  expect(textarea.value).toBe("new context");
});

test("an unsaved Project context draft survives navigating to another tab and back", async () => {
  render(<App {...baseProps()} initialContext="saved text" />);
  go("Project context");
  fireEvent.input(await screen.findByRole("textbox"), { target: { value: "half-written draft" } });
  go("Chat");
  go("Help");
  go("Project context");
  const textarea = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
  expect(textarea.value).toBe("half-written draft");
  expect(screen.getByText("Unsaved changes")).toBeTruthy();
});

test("the chat history survives navigating to another tab and back", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<App {...baseProps()} run={run} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hello" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("answer");

  go("Project context");
  go("Chat");

  expect(screen.getByText("hello")).toBeTruthy();
  expect(screen.getByText("answer")).toBeTruthy();
});

test("the Settings link points to settingsUrl and opens in a new tab, outside the extension iframe", () => {
  render(<App {...baseProps()} />);
  const link = screen.getByText("Settings").closest("a");
  expect(link?.getAttribute("href")).toBe("https://dev.azure.com/org/p1/_settings/pub.ext.settings-hub");
  // The hub runs in an iframe — a same-frame link would load ADO's full admin page inside the
  // extension frame; a new tab also keeps the chat.
  expect(link?.getAttribute("target")).toBe("_blank");
});

test("the chat survives the hub reloading (navigation in ADO) — saved per project", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "saved answer" };
    yield { type: "done" };
  }
  const first = render(<App {...baseProps()} run={run} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hello" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("saved answer");
  await waitFor(() => expect(sessionStorage.getItem("boardmate.chat.v1.p1")).toContain("saved answer"));
  first.unmount();

  // New iframe load: the same project gets the chat back, another one doesn't.
  const again = render(<App {...baseProps()} />);
  expect(screen.getByText("saved answer")).toBeTruthy();
  again.unmount();
  render(<App {...baseProps()} projectId="p2" />);
  expect(screen.queryByText("saved answer")).toBeNull();
});

test("onReadCurrent is passed on to the chat's field card (Show current)", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "proposal", proposal: { workItemId: 3, field: "System.Description", newValue: "new" } };
    yield { type: "done" };
  }
  const onReadCurrent = vi.fn(async () => "<p>live</p>");
  render(<App {...baseProps()} run={run} onReadCurrent={onReadCurrent} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "change" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  fireEvent.click(await screen.findByRole("button", { name: t("chat.showCurrent") }));
  await screen.findByText("live");
  expect(onReadCurrent).toHaveBeenCalledWith(3, "System.Description");
});

test("the Project context pill shows right away when initialContext is set, not when empty or blank", () => {
  const { unmount } = render(<App {...baseProps()} initialContext="  " />);
  expect(screen.queryByRole("button", { name: t("chat.contextActive") })).toBeNull();
  unmount();
  render(<App {...baseProps()} initialContext="rules" />);
  expect(screen.getByRole("button", { name: t("chat.contextActive") })).toBeTruthy();
});

test("clicking the pill opens the Project context tab", async () => {
  render(<App {...baseProps()} initialContext="rules" />);
  fireEvent.click(screen.getByRole("button", { name: t("chat.contextActive") }));
  expect(((await screen.findByRole("textbox")) as HTMLTextAreaElement).value).toBe("rules");
});

test("when the tab saves context, the pill in the chat updates", async () => {
  render(<App {...baseProps()} onSaveContext={vi.fn(async () => {})} />);
  expect(screen.queryByRole("button", { name: t("chat.contextActive") })).toBeNull();
  go("Project context");
  fireEvent.input(await screen.findByRole("textbox"), { target: { value: "new" } });
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText("Saved ✓");
  go("Chat");
  await waitFor(() => expect(screen.getByRole("button", { name: t("chat.contextActive") })).toBeTruthy());
});

test("configuredModel shows the model in the chat before the first response", () => {
  render(<App {...baseProps()} configuredModel="anthropic/claude-3-5-haiku-latest" />);
  expect(screen.getByTestId("chat-model").textContent).toBe("Claude Haiku");
});

// Final review K1: without a resolved ADO address there is no settings link (no guessed URL).
test("empty settingsUrl: no Settings link", () => {
  render(<App {...baseProps()} settingsUrl="" />);
  expect(screen.queryByRole("link", { name: /^Settings/ })).toBeNull();
  expect(screen.queryByRole("link", { name: /^Prompt templates/ })).toBeNull();
});

test("the Prompt templates link opens the templates tab in project settings", () => {
  render(<App {...baseProps()} />);
  const link = screen.getByRole("link", { name: "Prompt templates (opens in a new tab)" });
  expect(link.getAttribute("href")).toBe("https://dev.azure.com/org/p1/_settings/pub.ext.settings-hub?tab=templates");
  expect(link.getAttribute("target")).toBe("_blank");
});

test("the menu has Chat and Project context, no Usage; Chat is active on start", () => {
  render(<App {...baseProps()} />);
  const nav = screen.getByRole("navigation", { name: "Hub menu" });
  expect(within(nav).getByRole("button", { name: /^Chat/ }).getAttribute("aria-current")).toBe("page");
  within(nav).getByRole("button", { name: /^Project context/ });
  expect(within(nav).queryByRole("button", { name: /^Usage/ })).toBeNull();
  expect(screen.queryByRole("tablist")).toBeNull();
});

test("the Help view opens from the menu and shows the version", async () => {
  render(<App {...baseProps()} version="1.2.3" />);
  go("Help");
  expect(await screen.findByRole("heading", { name: "Help" })).toBeTruthy();
  expect(screen.getByText("Version 1.2.3")).toBeTruthy();
});

test("Help's arrow to Chat returns to the chat with its conversation", async () => {
  async function* run(): AsyncIterable<SseChunk> {
    yield { type: "delta", text: "answer" };
    yield { type: "done" };
  }
  render(<App {...baseProps()} run={run} />);
  fireEvent.input(screen.getByPlaceholderText(t("chat.placeholder")), { target: { value: "hello" } });
  fireEvent.click(screen.getByText(t("chat.send")));
  await screen.findByText("answer");

  go("Help");
  fireEvent.click(await screen.findByRole("button", { name: "Open Chat" }));

  await waitFor(() => expect(screen.queryByRole("heading", { name: "Help" })).toBeNull());
  expect(screen.getByText("hello")).toBeTruthy();
  expect(screen.getByText("answer")).toBeTruthy();
  const chatItem = within(screen.getByRole("navigation", { name: "Hub menu" })).getByRole("button", { name: /^Chat/ });
  expect(chatItem.getAttribute("aria-current")).toBe("page");
});

test("Help opens when Boardmate is off for the project", async () => {
  render(<App {...baseProps()} projectOff />);
  go("Help");
  expect(await screen.findByRole("heading", { name: "Help" })).toBeTruthy();
});

test("Help's Send feedback uses the hub's feedback dialog", async () => {
  const onFeedback = vi.fn();
  render(<App {...baseProps()} onFeedback={onFeedback} />);
  go("Help");
  await screen.findByRole("heading", { name: "Help" });
  fireEvent.click(within(document.querySelector(".help-aside") as HTMLElement).getByRole("button", { name: "Send feedback" }));
  expect(onFeedback).toHaveBeenCalledOnce();
});

/** A real click focuses the button first; fireEvent.click doesn't. */
async function activate(name: string) {
  const button = await screen.findByRole("button", { name });
  button.focus();
  fireEvent.click(button);
}

test("Help's arrow to Chat moves focus to the chat's input", async () => {
  render(<App {...baseProps()} />);
  go("Help");
  await activate("Open Chat");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText(t("chat.placeholder"))));
});

test("Help's arrow to another view moves focus to the content area", async () => {
  render(<App {...baseProps()} />);
  go("Help");
  await activate("Open Project context");
  await waitFor(() => expect(document.activeElement).toBe(document.querySelector(".hub-content")));
});

test("with the chat's input disabled, focus goes to the content area", async () => {
  render(<App {...baseProps()} projectOff />);
  go("Help");
  await activate("Open Chat");
  await waitFor(() => expect(document.activeElement).toBe(document.querySelector(".hub-content")));
});

test("choosing a view in the menu leaves focus on the menu item", async () => {
  render(<App {...baseProps()} />);
  const item = within(screen.getByRole("navigation", { name: "Hub menu" })).getByRole("button", { name: /^Project context/ });
  item.focus();
  fireEvent.click(item);
  await screen.findByRole("button", { name: /^Project context/ });
  expect(document.activeElement).toBe(item);
});
