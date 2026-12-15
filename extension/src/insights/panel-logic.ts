import { MAX_RECENT_REFS, MAX_SELECTED_ITEMS, type RecentRef } from "@boardmate/shared/src/dto";
import type { ChatStore } from "../chat/chat-persistence";
import type { SidebarItem } from "../api/sidebar-items-client";
import { TEST_CASE_TYPE, type MenuSource, type SidebarTab } from "../menu/menu-logic";
import { fill, t, type InsightsPanelStringKey } from "../i18n/en-insights-panel";

// The side panel's pure helpers.

/** This many characters of the title show in the placeholder; the rest becomes …. */
export const SHORT_TITLE_CHARS = 40;

export function shortTitle(title: string): string {
  const s = title.trim();
  return s.length > SHORT_TITLE_CHARS ? `${s.slice(0, SHORT_TITLE_CHARS).trimEnd()}…` : s;
}

/** The input's placeholder: `Ask about #51…` (M2), or `Ask about these 3 work items…` for several (M3). */
export function placeholderFor(ids: readonly number[]): string {
  return ids.length > 1 ? fill(t("sidebar.placeholderMany"), { n: ids.length }) : fill(t("insights.inputPlaceholderItem"), { id: ids[0] ?? "" });
}

/** The header's subline "Type · State · Iteration · under #47 Title" (missing parts are left out). */
export function subline(item: Pick<SidebarItem, "type" | "state" | "iteration" | "parentId">, parentTitle = ""): string {
  const under = item.parentId ? fill(t("sidebar.under"), { id: item.parentId, title: shortTitle(parentTitle) }).trim() : "";
  return [item.type, item.state, item.iteration, under].map((x) => x.trim()).filter(Boolean).join(" · ");
}

/** "#50", "#50 and #52", "#50, #52 and #54" (the header's selection and the multi-select starters). */
export function joinIds(ids: readonly number[]): string {
  const refs = ids.map((id) => `#${id}`);
  return refs.length <= 1 ? (refs[0] ?? "") : `${refs.slice(0, -1).join(", ")} ${t("sidebar.and")} ${refs.at(-1)}`;
}

/** The "selected in …" after the selection in the header (M3), by where the menu was opened. */
export function selectedIn(source: MenuSource | undefined): string {
  return t(source === "query" ? "sidebar.selectedQuery" : source === "backlog" ? "sidebar.selectedBacklog" : "sidebar.selected");
}

/** The chat's context pill: "Context: #51, its parent #47 and 3 children" (the parent is left out when there's none). */
export function contextPill(item: Pick<SidebarItem, "id" | "parentId" | "children">): string {
  const children = fill(t(item.children === 1 ? "sidebar.child" : "sidebar.children"), { n: item.children });
  return item.parentId
    ? fill(t("sidebar.contextParent"), { id: item.id, parent: item.parentId, children })
    : fill(t("sidebar.context"), { id: item.id, children });
}

/** The work items that aren't in the current project (by name, as ADO compares project names: case-insensitive). */
export function foreignItems(items: readonly Pick<SidebarItem, "id" | "project">[], projectName: string): number[] {
  const here = projectName.trim().toLowerCase();
  return items.filter((x) => x.project.trim().toLowerCase() !== here).map((x) => x.id);
}

/** The multi-select starters (M3): short labels, and the text sent names the work items. */
export function multiStarters(ids: readonly number[]): { label: string; text: string }[] {
  const v = { n: ids.length, ids: joinIds(ids) };
  return (
    [
      ["sidebar.starterCompare", "sidebar.starterCompareText"],
      ["sidebar.starterCommon", "sidebar.starterCommonText"],
      ["sidebar.starterRisk", "sidebar.starterRiskText"],
      ["sidebar.starterOrder", "sidebar.starterOrderText"],
    ] as const
  ).map(([label, text]) => ({ label: fill(t(label), v), text: fill(t(text), v) }));
}

const STARTERS: [InsightsPanelStringKey, InsightsPanelStringKey][] = [
  ["insights.starterReady", "insights.starterReadyText"],
  ["insights.starterBreakdown", "insights.starterBreakdownText"],
  ["insights.starterTests", "insights.starterTestsText"],
  ["insights.starterWeek", "insights.starterWeekText"],
  ["insights.starterChildren", "insights.starterChildrenText"],
];

/** A starter that sends a question, or (a test case) one that opens the test steps dialog. */
export type PanelStarter = { label: string; text: string } | { label: string; action: "test-steps" };

/**
 * The chat's starter suggestions: short label, and the text sent has the work item's #id (so the model knows which work
 * item). A test case gets "Test steps" (the dialog) instead of breaking down, writing test cases and its children.
 */
export function panelStarters(id: number, type?: string): PanelStarter[] {
  const asks = (keys: typeof STARTERS) => keys.map(([label, text]) => ({ label: t(label), text: fill(t(text), { id }) }));
  if (type !== TEST_CASE_TYPE) return asks(STARTERS);
  const [ready, week] = asks([STARTERS[0]!, STARTERS[3]!]);
  return [ready!, { label: t("insights.starterSteps"), action: "test-steps" }, week!];
}

/**
 * The conversation note's "recently mentioned work items" in the panel: the work item first (the one the conversation is about), then the conversation's
 * own, unique and at most MAX_RECENT_REFS. Without a title the work item is dropped (the engine requires a title).
 */
export function focusRecentRefs(focus: RecentRef, conversation: readonly RecentRef[]): RecentRef[] {
  const head = focus.title.trim() ? [focus] : [];
  const rest = conversation.filter((r) => !head.some((h) => h.id === r.id));
  return [...head, ...rest].slice(0, MAX_RECENT_REFS);
}

/** This many work items' panel chats are saved; the oldest saved is removed first (the hub's chat shares the storage). */
export const MAX_PANEL_CHATS = 10;
const PANEL_INDEX_KEY = "boardmate.chat.panel-index";

function readIndex(): string[] {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(PANEL_INDEX_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function writeIndex(index: string[]): void {
  try {
    sessionStorage.setItem(PANEL_INDEX_KEY, JSON.stringify(index));
  } catch {
    // blocked or full storage: the chat is still saved as well as it can be
  }
}

/**
 * The chat's storage per work item: the same sessionStorage as the hub, with the key `<project>.wi.<id>`
 * (boardmate.chat.v1.<project>.wi.<id>), or per selection `<project>.sel.<id>-<id>…` (M3). An empty chat isn't saved,
 * and at most MAX_PANEL_CHATS are saved (oldest saved is removed), so the hub's chat isn't pushed out. No test question
 * part in the panel.
 */
export function scopedChatStore(store: ChatStore, ids: number | readonly number[]): ChatStore {
  const list = typeof ids === "number" ? [ids] : ids;
  const scope = list.length > 1 ? `sel.${list.join("-")}` : `wi.${list[0]}`;
  const key = (projectId: string) => `${projectId}.${scope}`;
  const clear = (projectId: string) => {
    store.clear(key(projectId));
    writeIndex(readIndex().filter((k) => k !== key(projectId)));
  };
  return {
    load: (projectId) => store.load(key(projectId)),
    save: (projectId, chat) => {
      if (chat.history.length === 0) return clear(projectId);
      const k = key(projectId);
      const index = [...readIndex().filter((x) => x !== k), k];
      while (index.length > MAX_PANEL_CHATS) store.clear(index.shift()!);
      writeIndex(index);
      store.save(k, chat);
    },
    clear,
  };
}

/** A template reference (custom reviews and suggested templates). */
export interface TemplateRef {
  id: string;
  title: string;
}

/** The sidebar's configuration (from the menu or the field panel's openInsightsPanel), validated. */
export interface PanelConfig {
  projectId: string;
  /** The first (or only) work item. */
  workItemId: number;
  /** All the work items the sidebar opened on (1–MAX_SELECTED_ITEMS, unique). */
  workItemIds: number[];
  /** The tab to open on: the menu's choice; the field panel opens Insights. */
  tab: SidebarTab;
  /** Where the menu was opened; undefined = the field panel (which can run templates and reload the form). */
  source?: MenuSource;
  /** How many were selected in the menu (more than workItemIds when it was capped). */
  total: number;
  type?: string;
  /** The work item's title from the form ("" = unknown). */
  title: string;
  reviews: TemplateRef[];
  runnable: TemplateRef[];
  /** The field panel reloads the form after a write on the work item (proxy via the host). */
  onItemChanged?: () => Promise<unknown>;
  /** The host's panel (openPanel) or, for an older opener, the dialog. */
  close?: (result?: unknown) => void;
}

const refs = (x: unknown): TemplateRef[] =>
  Array.isArray(x)
    ? x.filter((r): r is TemplateRef => typeof r?.id === "string" && typeof r?.title === "string").map((r) => ({ id: r.id, title: r.title }))
    : [];

const closer = (x: unknown) => {
  const fn = (x as { close?: unknown } | undefined)?.close;
  return typeof fn === "function" ? (fn as (result?: unknown) => void).bind(x) : undefined;
};

const isId = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x > 0;
const TABS: readonly SidebarTab[] = ["chat", "insights", "breakdown"];
const SOURCES: readonly MenuSource[] = ["board", "backlog", "query", "form"];

/**
 * The configuration comes from another iframe (via the host): project and IDs must be valid (they end up in
 * ADO calls with the user's token, storage keys and the chat's text), otherwise null. The menu sends `workItemIds`,
 * the field panel `workItemId`; an invalid id in the list makes the whole configuration invalid. Other fields with
 * the wrong shape are dropped.
 */
export function parsePanelConfig(raw: unknown): PanelConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.projectId !== "string" || o.projectId === "") return null;
  const list = Array.isArray(o.workItemIds) ? (o.workItemIds as unknown[]) : [o.workItemId];
  if (list.length === 0 || !list.every(isId)) return null;
  const workItemIds = [...new Set(list)].slice(0, MAX_SELECTED_ITEMS);
  const close = closer(o.panel) ?? closer(o.dialog);
  const source = SOURCES.find((x) => x === o.source);
  return {
    projectId: o.projectId,
    workItemId: workItemIds[0]!,
    workItemIds,
    tab: TABS.find((x) => x === o.tab) ?? (source ? "chat" : "insights"),
    ...(source ? { source } : {}),
    total: isId(o.total) && o.total > workItemIds.length ? o.total : workItemIds.length,
    type: typeof o.type === "string" && o.type.trim() ? o.type : undefined,
    title: typeof o.title === "string" ? o.title : "",
    reviews: refs(o.reviews),
    runnable: refs(o.runnable),
    ...(typeof o.onItemChanged === "function" ? { onItemChanged: o.onItemChanged as () => Promise<unknown> } : {}),
    ...(close ? { close } : {}),
  };
}
