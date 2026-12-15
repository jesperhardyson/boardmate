import { test, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/preact";
import { Sidebar, type PanelChatProps, type SidebarBreakdownProps, type SidebarInsightsProps, type SidebarProps } from "./Sidebar";
import type { SidebarItem } from "../api/sidebar-items-client";

const ITEM: SidebarItem = {
  id: 51,
  title: "Schedule a pickup time",
  type: "User Story",
  state: "New",
  iteration: "Iteration 1",
  project: "Shop",
  parentId: 47,
  children: 0,
};
const many: SidebarItem[] = [50, 52, 54].map((id) => ({ ...ITEM, id, title: `Item ${id}`, parentId: undefined }));

function sidebar(over: Partial<SidebarProps> = {}) {
  const Chat = vi.fn((p: PanelChatProps) => <p data-testid="chat">chat:{p.ask ? `${p.ask.seq}:${p.ask.text}` : "-"}</p>);
  let insights: SidebarInsightsProps | undefined;
  const Insights = vi.fn((p: SidebarInsightsProps) => {
    insights = p;
    return (
      <div data-testid="insights">
        stale:{String(p.stale)}
        <button type="button" onClick={() => p.onAsk("What's missing?")}>
          Ask from insights
        </button>
      </div>
    );
  });
  let breakdown: SidebarBreakdownProps | undefined;
  const Breakdown = vi.fn((p: SidebarBreakdownProps) => {
    breakdown = p;
    return <p data-testid="breakdown">breakdown</p>;
  });
  const props: SidebarProps = {
    items: [ITEM],
    parentTitle: "Order ahead and pick up in store",
    initialTab: "chat",
    workItemUrl: (id) => `https://ado/p/_workitems/edit/${id}`,
    Chat,
    Insights,
    Breakdown,
    ...over,
  };
  render(<Sidebar {...props} />);
  return { Chat, Insights, Breakdown, insights: () => insights!, breakdown: () => breakdown! };
}

test("the header (M2): the mark, '#51' as a link to the work item and the title, and the subline", () => {
  sidebar();
  const h1 = screen.getByRole("heading", { level: 1 });
  expect(h1.textContent).toBe("#51 Schedule a pickup time");
  const link = screen.getByRole("link", { name: "#51" }) as HTMLAnchorElement;
  expect(link.href).toBe("https://ado/p/_workitems/edit/51");
  expect(link.target).toBe("_blank");
  screen.getByText("User Story · New · Iteration 1 · under #47 Order ahead and pick up in store");
  expect(document.querySelector(".bm-mark")?.getAttribute("aria-hidden")).toBe("true");
  // The host draws the close button: none of our own.
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
});

test("the tabs: Chat | Insights | Break down, the menu's choice open and focused; each tab mounts when it first opens", async () => {
  const { Chat, Insights, Breakdown } = sidebar({ initialTab: "insights" });
  const tabs = screen.getAllByRole("tab");
  expect(tabs.map((x) => x.textContent)).toEqual(["Chat", "Insights", "Break down"]);
  expect(screen.getByRole("tablist").getAttribute("aria-label")).toBe("Boardmate");
  expect(tabs[1].getAttribute("aria-selected")).toBe("true");
  expect(tabs[0].getAttribute("tabindex")).toBe("-1");
  await waitFor(() => expect(document.activeElement).toBe(tabs[1]));
  screen.getByTestId("insights");
  // Nothing else loads (or analyzes, or generates) before its tab opens.
  expect(Chat).not.toHaveBeenCalled();
  expect(Breakdown).not.toHaveBeenCalled();
  fireEvent.click(tabs[2]);
  await screen.findByTestId("breakdown");
  expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe("insp-tab-breakdown");
  // Back to Insights: it stays mounted (hidden), so the analysis survives the switch.
  fireEvent.click(tabs[1]);
  expect((screen.getByTestId("breakdown").closest("[role=tabpanel]") as HTMLElement).hidden).toBe(true);
  expect(Insights.mock.calls.length).toBeGreaterThan(0);
});

test("the menu's Ask opens on Chat: the Insights tab isn't mounted (no analysis)", async () => {
  const { Insights } = sidebar({ initialTab: "chat" });
  await screen.findByTestId("chat");
  expect(Insights).not.toHaveBeenCalled();
});

test("arrow keys, Home and End move between the three tabs", async () => {
  sidebar();
  const [chat, ins, brk] = screen.getAllByRole("tab");
  fireEvent.keyDown(chat, { key: "ArrowRight" });
  await waitFor(() => expect(document.activeElement).toBe(ins));
  fireEvent.keyDown(ins, { key: "End" });
  await waitFor(() => expect(document.activeElement).toBe(brk));
  fireEvent.keyDown(brk, { key: "ArrowRight" });
  await waitFor(() => expect(document.activeElement).toBe(chat));
  fireEvent.keyDown(chat, { key: "ArrowLeft" });
  await waitFor(() => expect(document.activeElement).toBe(brk));
  fireEvent.keyDown(brk, { key: "Home" });
  await waitFor(() => expect(document.activeElement).toBe(chat));
});

test("the Insights tab: the input below it asks the chat with Ask about #id…; a question from the tab too", async () => {
  sidebar({ initialTab: "insights" });
  const input = screen.getByPlaceholderText("Ask about #51…");
  fireEvent.input(input, { target: { value: "What's unclear?" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect((await screen.findByTestId("chat")).textContent).toBe("chat:1:What's unclear?");
  expect(screen.getAllByRole("tab")[0].getAttribute("aria-selected")).toBe("true");
  fireEvent.click(screen.getAllByRole("tab")[1]);
  fireEvent.click(screen.getByRole("button", { name: "Ask from insights" }));
  await waitFor(() => expect(screen.getByTestId("chat").textContent).toBe("chat:2:What's missing?"));
});

test("a write from the chat marks the analysis as stale until it runs again", async () => {
  let written: (() => void) | undefined;
  const { insights } = sidebar({
    initialTab: "insights",
    Chat: (p: PanelChatProps) => {
      written = p.onItemWritten;
      return <p data-testid="chat">chat</p>;
    },
  });
  fireEvent.click(screen.getAllByRole("tab")[0]);
  await screen.findByTestId("chat");
  written!();
  await waitFor(() => expect(screen.getByTestId("insights").textContent).toContain("stale:true"));
  insights().onState({ analyzing: true });
  await waitFor(() => expect(screen.getByTestId("insights").textContent).toContain("stale:false"));
});

test("Break down: after creating, the hint to refresh the board (from a menu) or to reload the work item (field panel)", async () => {
  const s = sidebar({ initialTab: "breakdown", source: "board" });
  await screen.findByTestId("breakdown");
  expect(screen.queryByText("Refresh the board to see the new work items.")).toBeNull();
  s.breakdown().onCreated();
  await screen.findByText("Refresh the board to see the new work items.");
});

test("Break down from the field panel: the hint to reload the work item", async () => {
  const s = sidebar({ initialTab: "breakdown" });
  await screen.findByTestId("breakdown");
  s.breakdown().onCreated();
  await screen.findByText("Reload the work item to see the new child work items.");
});

test("off for the project: the input below Insights is disabled; the chat gets off", async () => {
  sidebar({ initialTab: "insights", off: true });
  expect((document.querySelector(".insp-input input") as HTMLInputElement).disabled).toBe(true);
  expect((document.querySelector(".insp-send") as HTMLButtonElement).getAttribute("aria-disabled")).toBe("true");
});

test("Escape closes the panel unless a popup inside handled it", () => {
  const onEscape = vi.fn();
  sidebar({ onEscape });
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(onEscape).toHaveBeenCalledTimes(1);
  const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  e.preventDefault();
  document.body.dispatchEvent(e);
  expect(onEscape).toHaveBeenCalledTimes(1);
});

// --- M3: several work items ---

test("several work items: 'n work items', the ids as links and where they were selected", () => {
  sidebar({ items: many, source: "backlog" });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("3 work items");
  const sub = document.querySelector(".insp-sub") as HTMLElement;
  expect(sub.textContent).toBe("#50, #52 and #54 · selected in the backlog");
  expect((screen.getByRole("link", { name: "#52" }) as HTMLAnchorElement).href).toBe("https://ado/p/_workitems/edit/52");
});

test("several work items: Insights and Break down are disabled with a tooltip, and can't be opened", async () => {
  const { Insights, Breakdown } = sidebar({ items: many, source: "query", initialTab: "insights" });
  const [chat, ins, brk] = screen.getAllByRole("tab");
  // The menu's tab can't apply to several: the chat opens.
  expect(chat.getAttribute("aria-selected")).toBe("true");
  expect(ins.getAttribute("aria-disabled")).toBe("true");
  expect(ins.title).toBe("Insights works on one work item at a time");
  expect(brk.title).toBe("Break down works on one work item at a time");
  fireEvent.click(ins);
  fireEvent.click(brk);
  fireEvent.keyDown(chat, { key: "ArrowRight" });
  expect(chat.getAttribute("aria-selected")).toBe("true");
  expect(Insights).not.toHaveBeenCalled();
  expect(Breakdown).not.toHaveBeenCalled();
  expect(document.querySelector(".insp-sub")?.textContent).toContain("selected in the query results");
});

test("several work items: the info box's chips switch the panel to one work item", () => {
  const onPick = vi.fn();
  sidebar({ items: many, source: "backlog", onPick });
  screen.getByText("The chat knows all 3 work items. Insights and Break down work on one at a time — pick one:");
  fireEvent.click(screen.getByRole("button", { name: "Open #52 Item 52 on its own" }));
  expect(onPick).toHaveBeenCalledWith(52);
});

test("more selected than the cap: the header says only the first ones are used", () => {
  sidebar({ items: many, source: "backlog", total: 34 });
  screen.getByText("Boardmate uses the first 3 of the 34 selected work items.");
});

test("Send feedback in the header calls onFeedback; hidden without it", () => {
  const onFeedback = vi.fn();
  sidebar({ onFeedback });
  const btn = screen.getByRole("button", { name: "Send feedback" });
  expect(btn.closest("header")).toBeTruthy();
  fireEvent.click(btn);
  expect(onFeedback).toHaveBeenCalledOnce();
  cleanup();
  sidebar();
  expect(screen.queryByRole("button", { name: "Send feedback" })).toBeNull();
});
