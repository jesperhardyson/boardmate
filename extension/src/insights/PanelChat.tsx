import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { CustomFieldProposal } from "@boardmate/shared/src/custom-fields";
import type { CreateProposal, CreateWorkItemResponse, LinkProposal, RecentRef } from "@boardmate/shared";
import type { InsightsHelp } from "@boardmate/shared/src/insights";
import { ChatPanel, type ChatPanelProps, type ChatProposal, type ChatRunExtras } from "../chat/ChatPanel";
import { clearChat, loadChat, saveChat } from "../chat/chat-persistence";
import { openTestStepsDialog } from "../host-panel";
import { fill, t } from "../i18n/en-insights-panel";
import { contextPill, focusRecentRefs, multiStarters, panelStarters, placeholderFor, scopedChatStore } from "./panel-logic";
import type { PanelChatProps } from "./Sidebar";

// The sidebar's chat tab (lazy chunk): the hub's ChatPanel with the work item — or the selected work items (M3) — as
// the starting point.

/** The chat's write paths (same as the hub's, hub/ado-access.ts). */
export type PanelHandlers = Pick<ChatPanelProps, "onApproveProposal" | "onReadCurrent" | "onCreateWorkItem" | "onApplyLink" | "onApplyCustomField" | "onCreateNode">;

/** What index.tsx builds: the work item, the chat's calls and write paths. */
export interface PanelChatSetup {
  projectId: string;
  workItemId: number;
  title: string;
  type?: string;
  /** Like ChatPanel's run; `insightsHelp` is sent along when the question came from "Help me" (ChatRequest.insightsHelp). */
  run: (messages: Parameters<ChatPanelProps["run"]>[0], signal: AbortSignal, extras?: PanelRunExtras) => ReturnType<ChatPanelProps["run"]>;
  handlers: PanelHandlers;
  /** The work item's parent and number of children (the context pill); undefined = unknown (the pill names only the work item). */
  related?: { parentId?: number; children: number };
  /** Several work items selected in the menu (M3, at most 20): the chat's context is all of them. */
  selection?: RecentRef[];
  /** Opened from a menu, not the field panel: a write asks the user to refresh the board, not the form. */
  boardNotice?: boolean;
  /**
   * The field panel (via the panel's configuration): the work item changed. Answers "refreshed" when the form was
   * reloaded; any other answer, an error or no function → the panel asks the user to reload.
   */
  onItemChanged?: () => Promise<unknown>;
  /** The panel: a write touched the work item (the Insights tab marks the analysis as stale). */
  onItemWritten?: () => void;
  /** Other ChatPanel props (links, pickers, status, suggestions, usage). */
  chat?: Omit<ChatPanelProps, "run" | keyof PanelHandlers | "store" | "projectId" | "intro" | "ask" | "placeholder">;
  saveDelayMs?: number;
}

export type PanelRunExtras = ChatRunExtras & { insightsHelp?: InsightsHelp; selectedItems?: RecentRef[] };

/** Wait time for the field panel's answer before the panel asks the user to reload themselves (a later answer still applies). */
const ITEM_CHANGED_TIMEOUT_MS = 5000;
/** Writes close together (a plan's steps) give one reload. */
const ITEM_CHANGED_DEBOUNCE_MS = 300;
/** "The form is updated" disappears by itself; the prompt to reload stays until it's dismissed. */
const REFRESHED_NOTICE_MS = 6000;

/**
 * The write paths, with a notice when a successful write touches the work item: fields and custom fields on the work item, a
 * link where it's the source or target, or a new work item with it as the parent (ADO then gives the work item a
 * new revision). Plans go through the same paths.
 */
export function withItemChange(ids: number | readonly number[], h: PanelHandlers, changed: () => void): PanelHandlers {
  const mine = (id: number | undefined) => id !== undefined && (typeof ids === "number" ? id === ids : ids.includes(id));
  const after = <A, R>(fn: ((a: A) => Promise<R>) | undefined, touches: (a: A) => boolean) =>
    fn &&
    (async (a: A): Promise<R> => {
      try {
        const r = await fn(a);
        if (touches(a)) changed();
        return r;
      } catch (e) {
        // "May have been saved" (uncertain): the change may have reached the work item, so the form may be stale.
        if (touches(a) && (e as { uncertain?: unknown })?.uncertain === true) changed();
        throw e;
      }
    });
  return {
    ...h,
    onApproveProposal: after((p: ChatProposal) => h.onApproveProposal(p), (p) => mine(p.workItemId))!,
    onApplyCustomField: after(h.onApplyCustomField, (p: CustomFieldProposal) => mine(p.workItemId)),
    onApplyLink: after(h.onApplyLink, (p: LinkProposal) => mine(p.sourceId) || mine(p.targetId)),
    onCreateWorkItem: after<CreateProposal, CreateWorkItemResponse>(h.onCreateWorkItem, (p) => mine(p.parentId)),
  };
}

export function PanelChat({ setup, ask, off }: { setup: PanelChatSetup } & PanelChatProps) {
  const { projectId, workItemId, title, type, selection } = setup;
  const many = !!selection && selection.length > 1;
  const ids = many ? selection.map((r) => r.id) : [workItemId];
  const [notice, setNotice] = useState<"refreshed" | "reload" | null>(null);
  const seq = useRef(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const debounce = useRef<ReturnType<typeof setTimeout>>();
  // The chat's send (ChatPanel sets it on every render): starter suggestions and questions from outside.
  const sendRef = useRef<(text: string) => unknown>();
  const sendText = (text: string) => void sendRef.current?.(text);
  // The latest "Help me": sent with every call whose last question is exactly that text (also Try again).
  const helpRef = useRef<{ text: string; help: InsightsHelp }>();

  // A question from outside (the input on the Insights tab, "Ask the assistant"): a new seq sends it.
  // Focus: a question from outside moves focus to the chat's input (the Insights tab's box is hidden). If the tab opens
  // without a question, focus stays on the tab, as in a normal tablist (ChatPanel otherwise focuses the box on mount).
  useEffect(() => {
    if (ask) {
      if (ask.help) helpRef.current = { text: ask.text, help: ask.help };
      sendText(ask.text);
      wrapRef.current?.querySelector<HTMLTextAreaElement>(".chat-input-row textarea")?.focus();
    } else {
      document.getElementById("insp-tab-chat")?.focus();
    }
  }, [ask?.seq]);

  useEffect(() => () => clearTimeout(debounce.current), []);

  useEffect(() => {
    if (notice !== "refreshed") return;
    const timer = setTimeout(() => setNotice(null), REFRESHED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  /** A write touched the work item: ask the field panel to reload the form (batched, and the latest request wins). */
  function itemChanged(): void {
    setup.onItemWritten?.();
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => {
      const mine = ++seq.current;
      const show = (n: "refreshed" | "reload") => mine === seq.current && setNotice(n);
      const call = setup.onItemChanged;
      if (!call || setup.boardNotice) return show("reload");
      // No answer in time: ask for a reload; if "refreshed" comes later it replaces the prompt.
      const timer = setTimeout(() => show("reload"), ITEM_CHANGED_TIMEOUT_MS);
      void Promise.resolve()
        .then(call)
        .then(
          (r) => show(r === "refreshed" ? "refreshed" : "reload"),
          () => show("reload"),
        )
        .finally(() => clearTimeout(timer));
    }, ITEM_CHANGED_DEBOUNCE_MS);
  }

  const handlers = useMemo(() => withItemChange(ids, setup.handlers, itemChanged), []);
  // Only load/save/clear: the panel has no test questions, so their storage (localStorage) isn't in the sidebar's bundle.
  const store = useMemo(() => scopedChatStore({ load: loadChat, save: saveChat, clear: clearChat }, ids), []);
  // A test case's "Test steps" starter: the same dialog as the field panel and the menu (it reads and writes itself).
  const openSteps = (id = workItemId) =>
    void openTestStepsDialog({ projectId, workItemId: id }, (result) => {
      // Insights is stale only when the sidebar's own work item got new steps.
      if (result === "written" && id === workItemId) setup.onItemWritten?.();
    }).catch((e: unknown) => console.error("Boardmate: couldn't open test steps", e));
  const intro = useMemo(
    () =>
      many
        ? {
            greeting: fill(t("sidebar.greetingMany"), { n: ids.length }),
            // M3: starter cards, two per row.
            starters: (
              <div className="insp-starter-grid">
                {multiStarters(ids).map((s) => (
                  <button key={s.label} type="button" className="insp-starter" disabled={off} onClick={() => sendText(s.text)}>
                    {s.label}
                  </button>
                ))}
              </div>
            ),
          }
        : {
            greeting: fill(t("insights.chatGreeting"), { title: title.trim() || `#${workItemId}` }),
            starters: (
              <div className="starter-chips">
                {panelStarters(workItemId, type).map((s) => (
                  <button key={s.label} type="button" className="starter-chip" disabled={off} onClick={() => ("text" in s ? sendText(s.text) : openSteps())}>
                    {s.label}
                  </button>
                ))}
              </div>
            ),
          },
    [off],
  );
  const focus = { id: workItemId, title: title.trim(), type: type ?? "" };

  return (
    <div className="insp-chat-wrap" ref={wrapRef}>
      {!many && <p className="insp-pill">{setup.related ? contextPill({ id: workItemId, ...setup.related }) : fill(t("sidebar.contextOnly"), { id: workItemId })}</p>}
      {notice && (
        <div className="insp-notice">
          <p role="status">{t(notice === "refreshed" ? "insights.formRefreshed" : setup.boardNotice ? "sidebar.boardReload" : "insights.formReload")}</p>
          <button type="button" className="insp-notice-close" aria-label={t("insights.dismiss")} title={t("insights.dismiss")} onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}
      <ChatPanel
        {...setup.chat}
        onOpenTestSteps={openSteps}
        {...handlers}
        run={(messages, signal, extras) => {
          const last = messages[messages.length - 1];
          const help = helpRef.current && last?.role === "user" && last.content === helpRef.current.text ? helpRef.current.help : undefined;
          return setup.run(messages, signal, {
            ...extras,
            // One work item: it leads the recently mentioned. Several: they go as the selection (the conversation note).
            recentRefs: many ? (extras?.recentRefs ?? []) : focusRecentRefs(focus, extras?.recentRefs ?? []),
            ...(many ? { selectedItems: selection } : {}),
            ...(help ? { insightsHelp: help } : {}),
          });
        }}
        projectId={projectId}
        store={store}
        intro={intro}
        sendRef={sendRef}
        placeholder={placeholderFor(ids)}
        projectOff={off}
        {...(setup.saveDelayMs !== undefined ? { saveDelayMs: setup.saveDelayMs } : {})}
      />
    </div>
  );
}
