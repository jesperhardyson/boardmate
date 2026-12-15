import { test, expect } from "vitest";
import { contextIds, contextSource, menuRequest, stepsAction } from "./menu-logic";

// The action context per surface (fixtures: the keys ADO is known to send; not verified live).
const BOARD_CARD = { id: 51, workItemType: "User Story", team: { id: "t1", name: "Shop Team" } };
const BOARD_CARD_WITH_LIST = { id: 51, workItemIds: [51], team: { id: "t1" } };
const BACKLOG_ONE = { workItemIds: [51], ids: [51], team: { id: "t1" } };
const BACKLOG_MANY = { workItemIds: [50, 52, 54], ids: [50, 52, 54], team: { id: "t1" } };
const QUERY_RESULTS = { ids: [12, 13], workItemIds: [12, 13], query: { id: "q1", wiql: "SELECT …" }, columns: [] };
const QUERY_IDS_ONLY = { ids: [12], queryId: "q1" };
const FORM_TOOLBAR = { workItemId: 51, id: 51, workItemTypeName: "User Story", workItemDirty: false, isNew: false };
const FORM_UNSAVED = { workItemId: 0, id: 0, isNew: true };

test("contextIds: each surface's shape", () => {
  expect(contextIds(BOARD_CARD)).toEqual([51]);
  expect(contextIds(BOARD_CARD_WITH_LIST)).toEqual([51]);
  expect(contextIds(BACKLOG_ONE)).toEqual([51]);
  expect(contextIds(BACKLOG_MANY)).toEqual([50, 52, 54]);
  expect(contextIds(QUERY_RESULTS)).toEqual([12, 13]);
  expect(contextIds(QUERY_IDS_ONLY)).toEqual([12]);
  expect(contextIds(FORM_TOOLBAR)).toEqual([51]);
  expect(contextIds(FORM_UNSAVED)).toEqual([]);
});

test("contextIds: a list of contexts, ids as strings, duplicates and junk", () => {
  expect(contextIds([{ id: 3 }, { id: "4" }, { id: 3 }])).toEqual([3, 4]);
  expect(contextIds({ workItemIds: [1, "x", -2, 2.5, 1, 9] })).toEqual([1, 9]);
  expect(contextIds(null)).toEqual([]);
  expect(contextIds("51")).toEqual([]);
  expect(contextIds({ id: "51abc" })).toEqual([]);
});

test("contextSource: query results, the form, a backlog and a board card", () => {
  expect(contextSource(QUERY_RESULTS)).toBe("query");
  expect(contextSource(QUERY_IDS_ONLY)).toBe("query");
  expect(contextSource(FORM_TOOLBAR)).toBe("form");
  expect(contextSource(BACKLOG_MANY)).toBe("backlog");
  expect(contextSource(BOARD_CARD)).toBe("board");
  expect(contextSource(undefined)).toBe("board");
});

test("menuRequest: one work item opens the chosen tab", () => {
  expect(menuRequest(BOARD_CARD, "insights")).toEqual({ workItemIds: [51], tab: "insights", source: "board", total: 1 });
  expect(menuRequest(BOARD_CARD, "breakdown")?.tab).toBe("breakdown");
  expect(menuRequest(BOARD_CARD, "chat")?.tab).toBe("chat");
});

test("menuRequest: several work items always open the chat (Insights and Break down work on one at a time)", () => {
  const req = menuRequest(BACKLOG_MANY, "insights");
  expect(req?.tab).toBe("chat");
  expect(req?.workItemIds.length).toBeGreaterThan(1);
  expect(req?.source).toBe("backlog");
});

test("menuRequest: more than 20 selected — the first 20 go to the panel, with the total", () => {
  const ids = Array.from({ length: 25 }, (_, i) => i + 1);
  const req = menuRequest({ workItemIds: ids }, "chat");
  expect(req?.workItemIds).toEqual(ids.slice(0, 20));
  expect(req?.total).toBe(25);
});

test("menuRequest: no work item (an unsaved form) gives nothing to open", () => {
  expect(menuRequest(FORM_UNSAVED, "chat")).toBeNull();
});

test("stepsAction: one work item opens the test steps dialog (it tells a non-test case itself); several open the sidebar on Chat; none nothing", () => {
  expect(stepsAction(BOARD_CARD)).toEqual({ workItemId: 51, unsaved: false });
  expect(stepsAction(FORM_TOOLBAR)).toEqual({ workItemId: 51, unsaved: false });
  expect(stepsAction(BACKLOG_ONE)).toEqual({ workItemId: 51, unsaved: false });
  expect(stepsAction(BACKLOG_MANY)).toEqual({ sidebar: { workItemIds: [50, 52, 54], tab: "chat", source: "backlog", total: 3 } });
  expect(stepsAction(FORM_UNSAVED)).toBeNull();
});

test("stepsAction: a form with unsaved changes asks to save first (the dialog writes through REST)", () => {
  expect(stepsAction({ ...FORM_TOOLBAR, workItemDirty: true })).toEqual({ workItemId: 51, unsaved: true });
});
