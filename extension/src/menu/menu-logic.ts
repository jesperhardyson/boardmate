import { MAX_SELECTED_ITEMS } from "@boardmate/shared/src/dto";

// The Boardmate menu item (M1): one item with a submenu of three actions, on board cards, backlog rows, query
// results and the work item form's toolbar menu. The action context differs per surface and isn't typed by the
// SDK, so everything here reads it defensively. Not verified live: the exact shapes below are what ADO is known
// to send (several extensions read the same keys) — each one is covered by a fixture in menu-logic.test.ts.

/** The sidebar tab a menu choice opens. */
export type SidebarTab = "chat" | "insights" | "breakdown";
/** Where the menu was opened: decides the header's "selected in …" line and the refresh hint. */
export type MenuSource = "board" | "backlog" | "query" | "form";

/** What the sidebar's configuration gets from the menu (validated again by the panel: parsePanelConfig). */
export interface SidebarRequest {
  workItemIds: number[];
  tab: SidebarTab;
  source: MenuSource;
  /** How many work items were selected (more than MAX_SELECTED_ITEMS → the panel says only the first ones are used). */
  total: number;
}

const isId = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x > 0;

/** The objects to read ids from: the context itself, or each entry when the host passes a list. */
const contexts = (ctx: unknown): Record<string, unknown>[] =>
  (Array.isArray(ctx) ? ctx : [ctx]).filter((c): c is Record<string, unknown> => typeof c === "object" && c !== null);

/**
 * The selected work item ids, unique and in order:
 * - backlog rows and query results: `workItemIds` (or `ids`) — one or several;
 * - a board card: `id` (some builds also send `workItemIds`);
 * - the form's toolbar menu: `workItemId` (or `id`); an unsaved work item has 0 → nothing.
 * Numbers sent as strings ("51") are accepted; anything else is ignored.
 */
export function contextIds(ctx: unknown): number[] {
  const out: number[] = [];
  const add = (v: unknown) => {
    const n = typeof v === "string" && /^\d{1,9}$/.test(v) ? Number(v) : v;
    if (isId(n) && !out.includes(n)) out.push(n);
  };
  for (const c of contexts(ctx)) {
    const list = Array.isArray(c.workItemIds) ? c.workItemIds : Array.isArray(c.ids) ? c.ids : null;
    if (list) list.forEach(add);
    else {
      add(c.workItemId);
      add(c.id);
    }
  }
  return out;
}

/** The surface, from the context's keys (query results carry the query; the form carries workItemId). */
export function contextSource(ctx: unknown): MenuSource {
  const c = contexts(ctx)[0] ?? {};
  if ("query" in c || "queryId" in c || "queryText" in c) return "query";
  if ("workItemId" in c || "workItemDirty" in c || "isNew" in c) return "form";
  if (Array.isArray(c.workItemIds) || Array.isArray(c.ids)) return "backlog";
  return "board";
}

/**
 * What a menu action opens: the selected work items (the first MAX_SELECTED_ITEMS, with the total) on the chosen tab.
 * Several selected → always the chat: Insights and Break down work on one work item at a time (M3), and the sidebar
 * lets the user pick one. No work item (an unsaved form) → null, nothing opens.
 */
export function menuRequest(ctx: unknown, tab: SidebarTab): SidebarRequest | null {
  const all = contextIds(ctx);
  if (all.length === 0) return null;
  const workItemIds = all.slice(0, MAX_SELECTED_ITEMS);
  return { workItemIds, tab: workItemIds.length > 1 ? "chat" : tab, source: contextSource(ctx), total: all.length };
}

/** The test case type (system type: the same name in every process, not renamed in inherited ones). */
export const TEST_CASE_TYPE = "Test Case";

/**
 * "Boardmate: Test steps" (a static action on every type — ADO's Boards menus don't render action providers): one
 * work item → the test steps dialog, which tells a non–test case itself; `unsaved` = the form has unsaved changes, and
 * the dialog writes through REST, so it asks to save first. Several → the sidebar on Chat, like the other actions.
 */
export function stepsAction(ctx: unknown): { workItemId: number; unsaved: boolean } | { sidebar: SidebarRequest } | null {
  const req = menuRequest(ctx, "chat");
  if (!req) return null;
  if (req.total > 1) return { sidebar: req };
  return { workItemId: req.workItemIds[0]!, unsaved: (contexts(ctx)[0] ?? {}).workItemDirty === true };
}
