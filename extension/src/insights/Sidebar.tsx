import type { ComponentType } from "react";
import { useEffect, useRef, useState } from "preact/hooks";
import type { InsightsHelp } from "@boardmate/shared/src/insights";
import type { SidebarItem } from "../api/sidebar-items-client";
import type { MenuSource, SidebarTab } from "../menu/menu-logic";
import { fill, t } from "../i18n/en-insights-panel";
import { BoardmateMark } from "../ui/BoardmateMark";
import { SendIcon } from "../ui/icons";
import { placeholderFor, selectedIn, shortTitle, subline } from "./panel-logic";

/** What the chat tab gets: a question from outside (the input on the Insights tab, "Ask the assistant", "Help me"). */
export interface PanelChatProps {
  /** `help`: the question came from "Help me" on an issue and is sent with insightsHelp (the engine steers the answer). */
  ask?: { text: string; seq: number; help?: InsightsHelp };
  /** The chat wrote to the work item: the Insights tab marks the analysis as stale. */
  onItemWritten?: () => void;
  /** Boardmate is off for the project: the chat shows the notice and its input is disabled. */
  off?: boolean;
}

/** What the Insights tab gets (index.tsx runs the analysis in it, so nothing is analyzed before the tab opens). */
export interface SidebarInsightsProps {
  /** The chat has changed the work item since the analysis. */
  stale: boolean;
  /** A question for the chat tab (Ask the assistant, Help me). */
  onAsk: (text: string, help?: InsightsHelp) => void;
  /** The analysis state: "analyzing" clears the stale line. */
  onState: (s: { analyzing: boolean }) => void;
}

/** What the Break down tab gets. */
export interface SidebarBreakdownProps {
  /** At least one child was created: the tab says to refresh the board. */
  onCreated: () => void;
}

export interface SidebarProps {
  /** The work items the sidebar is about: one (M2) or several selected in the menu (M3). */
  items: SidebarItem[];
  /** The single work item's parent title ("" = unknown). */
  parentTitle?: string;
  /** Where the menu was opened (undefined = the field panel). */
  source?: MenuSource;
  /** How many were selected (more than `items` when the menu capped the selection). */
  total?: number;
  initialTab: SidebarTab;
  workItemUrl: (id: number) => string | undefined;
  Chat: ComponentType<PanelChatProps>;
  Insights: ComponentType<SidebarInsightsProps>;
  Breakdown: ComponentType<SidebarBreakdownProps>;
  /** Boardmate is off for the project: the inputs are disabled (each tab shows the notice). */
  off?: boolean;
  /** Several work items: a chip in the info box opens the sidebar on that one work item. */
  onPick?: (id: number) => void;
  /** Escape inside the panel (the host's own Escape handling doesn't see keys in our iframe). */
  onEscape?: () => void;
  /** Send feedback (a host dialog); hidden without it. */
  onFeedback?: () => void;
}

const TABS: SidebarTab[] = ["chat", "insights", "breakdown"];
const LABEL: Record<SidebarTab, Parameters<typeof t>[0]> = { chat: "insights.tabChat", insights: "insights.tabInsights", breakdown: "sidebar.tabBreakdown" };
const ONE_AT_A_TIME: Partial<Record<SidebarTab, Parameters<typeof t>[0]>> = { insights: "sidebar.oneInsights", breakdown: "sidebar.oneBreakdown" };

/** A work item's #id as a link to it in a new tab (text when the ADO address is unknown). */
function ItemLink({ id, href }: { id: number; href: string | undefined }) {
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" title={fill(t("sidebar.openItem"), { id })}>
      #{id}
    </a>
  ) : (
    <>#{id}</>
  );
}

/**
 * The Boardmate sidebar (M2/M3) in ADO's side panel: our header (the mark, "#id Title", the subline), the tabs Chat,
 * Insights and Break down, and their content. The host draws the panel's frame and close button. Each tab mounts the
 * first time it opens and then stays (hidden), so the conversation and the analysis survive tab switches — and
 * nothing is analyzed or generated before its tab opens. Several work items: the chat only.
 */
export function Sidebar({ items, parentTitle = "", source, total, initialTab, workItemUrl, Chat, Insights, Breakdown, off, onPick, onEscape, onFeedback }: SidebarProps) {
  const many = items.length > 1;
  const item = items[0]!;
  const ids = items.map((x) => x.id);
  const enabled = (x: SidebarTab) => !many || x === "chat";
  const [tab, setTab] = useState<SidebarTab>(enabled(initialTab) ? initialTab : "chat");
  const [opened, setOpened] = useState<Set<SidebarTab>>(() => new Set([tab]));
  const [ask, setAsk] = useState<PanelChatProps["ask"]>(undefined);
  const [draft, setDraft] = useState("");
  // The chat has changed the work item since the analysis; cleared when a new analysis starts.
  const [stale, setStale] = useState(false);
  const [created, setCreated] = useState(false);
  const tabRefs = useRef<Partial<Record<SidebarTab, HTMLButtonElement | null>>>({});
  // The input below the Insights tab asks the chat, which is AI: greyed out when Boardmate is off.
  const noAi = off;

  // Focus moves into the panel on open: the active tab (the chat's box takes it when a question is sent).
  useEffect(() => {
    tabRefs.current[tab]?.focus();
  }, []);

  useEffect(() => {
    if (!onEscape) return;
    const onKey = (e: KeyboardEvent) => {
      // A popup inside (the @ list, a picker) handles its own Escape first and prevents the default.
      if (e.key === "Escape" && !e.defaultPrevented) onEscape();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onEscape]);

  function select(next: SidebarTab, focus = false): void {
    if (!enabled(next)) return;
    setTab(next);
    setOpened((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
    if (focus) tabRefs.current[next]?.focus();
  }

  // Stable (the Chat wrapper in index.tsx passes it on to the lazy chat once).
  const markStale = useRef(() => setStale(true)).current;
  const onInsightsState = useRef((s: { analyzing: boolean }) => {
    if (s.analyzing) setStale(false);
  }).current;
  const onCreated = useRef(() => {
    setCreated(true);
    setStale(true);
  }).current;

  function askChat(text: string, help?: InsightsHelp): void {
    const q = text.trim();
    if (!q || noAi) return;
    setAsk((prev) => ({ text: q, seq: (prev?.seq ?? 0) + 1, ...(help ? { help } : {}) }));
    select("chat");
  }

  function onTabKey(e: { key: string; preventDefault: () => void }): void {
    const live = TABS.filter(enabled);
    const i = live.indexOf(tab);
    const next =
      e.key === "ArrowRight" ? live[(i + 1) % live.length] :
      e.key === "ArrowLeft" ? live[(i + live.length - 1) % live.length] :
      e.key === "Home" ? live[0] :
      e.key === "End" ? live[live.length - 1] :
      null;
    if (!next) return;
    e.preventDefault();
    select(next, true);
  }

  const panel = (x: SidebarTab) => ({
    role: "tabpanel",
    id: `insp-panel-${x}`,
    "aria-labelledby": `insp-tab-${x}`,
    hidden: tab !== x,
  });

  return (
    <div className="insp">
      <header className="insp-head">
        <BoardmateMark />
        <div className="insp-head-text">
          {many ? (
            <>
              <h1 className="insp-title">{fill(t("sidebar.many"), { n: items.length })}</h1>
              <span className="insp-sub">
                {ids.map((id, i) => (
                  <span key={id}>
                    {i > 0 && (i === ids.length - 1 ? ` ${t("sidebar.and")} ` : ", ")}
                    <ItemLink id={id} href={workItemUrl(id)} />
                  </span>
                ))}
                {` · ${selectedIn(source)}`}
              </span>
              {total !== undefined && total > items.length && (
                <span className="insp-sub">{fill(t("sidebar.capped"), { n: items.length, total })}</span>
              )}
            </>
          ) : (
            <>
              <h1 className="insp-title">
                <ItemLink id={item.id} href={workItemUrl(item.id)} /> {item.title}
              </h1>
              <span className="insp-sub">{subline(item, parentTitle)}</span>
            </>
          )}
        </div>
        {onFeedback && (
          <button type="button" className="btn-link insp-feedback" onClick={onFeedback}>
            {t("sidebar.feedback")}
          </button>
        )}
      </header>

      <div className="insp-tabs" role="tablist" aria-label={t("sidebar.tabs")}>
        {TABS.map((x) => {
          const off1 = !enabled(x);
          const tip = off1 ? ONE_AT_A_TIME[x] : undefined;
          return (
            <button
              key={x}
              ref={(el) => {
                tabRefs.current[x] = el;
              }}
              type="button"
              role="tab"
              id={`insp-tab-${x}`}
              // A tabpanel exists only once its tab has been opened.
              aria-controls={opened.has(x) ? `insp-panel-${x}` : undefined}
              aria-selected={tab === x ? "true" : "false"}
              aria-disabled={off1 ? "true" : undefined}
              title={tip ? t(tip) : undefined}
              tabIndex={tab === x ? 0 : -1}
              className={`insp-tab${tab === x ? " is-on" : ""}`}
              onClick={() => select(x)}
              onKeyDown={onTabKey}
            >
              {t(LABEL[x])}
            </button>
          );
        })}
      </div>

      {opened.has("chat") && (
        <div className="insp-body insp-chat" {...panel("chat")}>
          {many && (
            <div className="insp-info">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5M12 8h.01" />
              </svg>
              <div className="insp-info-text">
                <span>{fill(t("sidebar.pickOne"), { n: items.length })}</span>
                <span className="insp-picks">
                  {items.map((x) => (
                    <button
                      key={x.id}
                      type="button"
                      className="insp-pick"
                      aria-label={fill(t("sidebar.pickLabel"), { id: x.id, title: shortTitle(x.title) }).trim()}
                      title={x.title}
                      onClick={() => onPick?.(x.id)}
                    >
                      #{x.id}
                    </button>
                  ))}
                </span>
              </div>
            </div>
          )}
          <Chat ask={ask} onItemWritten={markStale} off={off} />
        </div>
      )}

      {!many && opened.has("insights") && (
        <div className="insp-body" {...panel("insights")}>
          <div className="insp-scroll">
            <Insights stale={stale} onAsk={askChat} onState={onInsightsState} />
          </div>
          <form
            className="insp-input"
            onSubmit={(e) => {
              e.preventDefault();
              askChat(draft);
              setDraft("");
            }}
          >
            <label className="insp-input-box">
              <span className="sr-only">{t("insights.inputLabel")}</span>
              <input type="text" value={draft} placeholder={placeholderFor(ids)} disabled={noAi} onInput={(e) => setDraft(e.currentTarget.value)} />
              <button type="submit" className="insp-send" aria-label={t("insights.send")} title={t("insights.send")} disabled={noAi} aria-disabled={noAi}>
                <SendIcon />
              </button>
            </label>
          </form>
        </div>
      )}

      {!many && opened.has("breakdown") && (
        <div className="insp-body" {...panel("breakdown")}>
          <div className="insp-scroll">
            <Breakdown onCreated={onCreated} />
            {created && (
              <p className="ins-muted insp-refresh" role="status">
                {t(source && source !== "form" ? "sidebar.refreshBoard" : "sidebar.reloadItem")}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
