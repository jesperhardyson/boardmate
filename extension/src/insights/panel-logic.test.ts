import { test, expect, vi, afterEach } from "vitest";

afterEach(() => sessionStorage.clear());
import {
  contextPill,
  focusRecentRefs,
  foreignItems,
  joinIds,
  MAX_PANEL_CHATS,
  multiStarters,
  panelStarters,
  parsePanelConfig,
  placeholderFor,
  scopedChatStore,
  selectedIn,
  shortTitle,
  subline,
} from "./panel-logic";
import type { ChatStore } from "../chat/chat-persistence";

test("shortTitle cuts long titles with … and leaves short ones", () => {
  expect(shortTitle("Short title")).toBe("Short title");
  expect(shortTitle("  space  ")).toBe("space");
  const long = "Filter the work item list by state and assignee across the whole project";
  expect(shortTitle(long)).toBe(`${long.slice(0, 40).trimEnd()}…`);
});

test("placeholder: Ask about #id… for one work item, these n work items for several", () => {
  expect(placeholderFor([51])).toBe("Ask about #51…");
  expect(placeholderFor([50, 52, 54])).toBe("Ask about these 3 work items…");
});

test("subline: type · state · iteration · under #parent title (missing parts left out)", () => {
  const item = { type: "User Story", state: "New", iteration: "Iteration 1", parentId: 47 };
  expect(subline(item, "Order ahead and pick up in store")).toBe("User Story · New · Iteration 1 · under #47 Order ahead and pick up in store");
  expect(subline(item)).toBe("User Story · New · Iteration 1 · under #47");
  expect(subline({ type: "Bug", state: "", iteration: "" })).toBe("Bug");
});

test("joinIds and selectedIn: the multi-select header's line", () => {
  expect(joinIds([50])).toBe("#50");
  expect(joinIds([50, 52])).toBe("#50 and #52");
  expect(joinIds([50, 52, 54])).toBe("#50, #52 and #54");
  expect(selectedIn("backlog")).toBe("selected in the backlog");
  expect(selectedIn("query")).toBe("selected in the query results");
  expect(selectedIn(undefined)).toBe("selected");
});

test("contextPill: the work item, its parent and its children", () => {
  expect(contextPill({ id: 51, parentId: 47, children: 0 })).toBe("Context: #51, its parent #47 and 0 children");
  expect(contextPill({ id: 51, children: 1 })).toBe("Context: #51 and 1 child");
});

test("foreignItems: work items outside the current project, compared by name without case", () => {
  const items = [{ id: 1, project: "Shop" }, { id: 2, project: "shop " }, { id: 3, project: "Other" }, { id: 4, project: "" }];
  expect(foreignItems(items, "Shop")).toEqual([3, 4]);
});

test("multiStarters: four labels; the text sent names the work items", () => {
  const s = multiStarters([50, 52, 54]);
  expect(s.map((x) => x.label)).toEqual([
    "Compare these 3 items",
    "What do they have in common?",
    "Which one is the riskiest?",
    "Suggest an order to work on them",
  ]);
  expect(s[0].text).toBe("Compare #50, #52 and #54");
  for (const x of s) expect(x.text).toContain("#50, #52 and #54");
});

test("the starters show short labels but send text with the work item's ID", () => {
  const s = panelStarters(42);
  expect(s.map((x) => x.label)).toEqual([
    "What's missing for it to be ready?",
    "Break down into tasks",
    "Write test cases",
    "What happened in the last week?",
    "Which children aren't done?",
  ]);
  for (const x of s) expect("text" in x && x.text).toContain("#42");
});

test("a test case's starters: Test steps (opens the dialog) instead of breaking down or writing test cases", () => {
  const s = panelStarters(62, "Test Case");
  expect(s.map((x) => x.label)).toEqual(["What's missing for it to be ready?", "Test steps", "What happened in the last week?"]);
  expect(s[1]).toEqual({ label: "Test steps", action: "test-steps" });
  expect("text" in s[0]! && s[0].text).toContain("#62");
});

test("focusRecentRefs: the work item first, then the conversation's own without duplicates, at most 5", () => {
  const focus = { id: 3, title: "Filter", type: "User Story" };
  const conv = [1, 3, 4, 5, 6, 7].map((id) => ({ id, title: `T${id}`, type: "Task" }));
  expect(focusRecentRefs(focus, conv).map((r) => r.id)).toEqual([3, 1, 4, 5, 6]);
  expect(focusRecentRefs(focus, [])).toEqual([focus]);
  // Without a title the work item can't be in the note (the engine requires a title): the conversation's own apply.
  expect(focusRecentRefs({ id: 3, title: " ", type: "" }, conv.slice(0, 2)).map((r) => r.id)).toEqual([1, 3]);
});

test("scopedChatStore saves per work item and has no test question part", () => {
  const base: ChatStore = { load: vi.fn(() => null), save: vi.fn(), clear: vi.fn(), countQuestions: () => 1, saveQuestion: () => true };
  const s = scopedChatStore(base, 7);
  s.load("p1");
  s.save("p1", { history: [{ role: "user", content: "x", at: 1 }] } as never);
  s.clear("p1");
  expect(base.load).toHaveBeenCalledWith("p1.wi.7");
  expect(base.save).toHaveBeenCalledWith("p1.wi.7", { history: [{ role: "user", content: "x", at: 1 }] });
  expect(base.clear).toHaveBeenCalledWith("p1.wi.7");
  expect(s.countQuestions).toBeUndefined();
  expect(s.saveQuestion).toBeUndefined();
});

test("scopedChatStore: an empty chat isn't saved; at most MAX_PANEL_CHATS work items, oldest saved is removed", () => {
  const base: ChatStore = { load: vi.fn(() => null), save: vi.fn(), clear: vi.fn() };
  const chat = { history: [{ role: "user", content: "x", at: 1 }] } as never;
  scopedChatStore(base, 1).save("p1", { history: [] } as never);
  expect(base.save).not.toHaveBeenCalled();
  expect(base.clear).toHaveBeenCalledWith("p1.wi.1");
  for (let id = 1; id <= MAX_PANEL_CHATS + 2; id++) scopedChatStore(base, id).save("p1", chat);
  expect(base.clear).toHaveBeenCalledWith("p1.wi.1");
  expect(base.clear).toHaveBeenCalledWith("p1.wi.2");
  expect(base.clear).not.toHaveBeenCalledWith("p1.wi.3");
  // Saving the same work item again moves it last and removes nothing new.
  const before = (base.clear as ReturnType<typeof vi.fn>).mock.calls.length;
  scopedChatStore(base, 3).save("p1", chat);
  expect((base.clear as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before);
});

test("scopedChatStore: several work items are saved per selection", () => {
  const base: ChatStore = { load: vi.fn(() => null), save: vi.fn(), clear: vi.fn() };
  scopedChatStore(base, [50, 52]).load("p1");
  scopedChatStore(base, [51]).load("p1");
  expect(base.load).toHaveBeenCalledWith("p1.sel.50-52");
  expect(base.load).toHaveBeenCalledWith("p1.wi.51");
});

test("parsePanelConfig: the menu's configuration — ids, tab, source and total", () => {
  expect(parsePanelConfig({ projectId: "p1", workItemIds: [50, 52, 50], tab: "chat", source: "backlog", total: 2 })).toMatchObject({
    workItemId: 50,
    workItemIds: [50, 52],
    tab: "chat",
    source: "backlog",
    total: 2,
  });
  // The cap, and a total above it is kept for the "first 20 of 34" line.
  const many = parsePanelConfig({ projectId: "p1", workItemIds: Array.from({ length: 25 }, (_, i) => i + 1), total: 34 });
  expect(many?.workItemIds).toHaveLength(20);
  expect(many?.total).toBe(34);
  // Unknown tab or source: dropped; the menu's default tab is Chat, the field panel's is Insights.
  expect(parsePanelConfig({ projectId: "p1", workItemIds: [3], tab: "x", source: "board" })?.tab).toBe("chat");
  expect(parsePanelConfig({ projectId: "p1", workItemId: 3 })).toMatchObject({ tab: "insights", workItemIds: [3], total: 1 });
  expect(parsePanelConfig({ projectId: "p1", workItemId: 3, source: "x" })?.source).toBeUndefined();
  for (const bad of [{ projectId: "p1", workItemIds: [] }, { projectId: "p1", workItemIds: [3, "4"] }, { projectId: "p1", workItemIds: [3, 0] }]) {
    expect(parsePanelConfig(bad)).toBeNull();
  }
});

test("parsePanelConfig: the configuration from the field panel's iframe is validated", () => {
  const ok = parsePanelConfig({ projectId: "p1", workItemId: 3, type: "Bug", title: "T", reviews: [{ id: "a", title: "A" }, { id: 1 }], runnable: "x" });
  expect(ok).toMatchObject({ projectId: "p1", workItemId: 3, type: "Bug", title: "T", reviews: [{ id: "a", title: "A" }], runnable: [] });
  expect(parsePanelConfig({ projectId: "p1", workItemId: 3, type: 5, title: {} })).toMatchObject({ type: undefined, title: "" });
  for (const bad of [null, {}, { projectId: "p1", workItemId: 0 }, { projectId: "p1", workItemId: "3" }, { projectId: "", workItemId: 3 }, { projectId: "p1", workItemId: 1.5 }]) {
    expect(parsePanelConfig(bad)).toBeNull();
  }
});
