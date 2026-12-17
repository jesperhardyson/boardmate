import "../ui/styles.css";
import { render } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import * as SDK from "azure-devops-extension-sdk";
import { initSdk } from "../sdk-init";
import { applyLanguage } from "../i18n/language";
import { adoOrgBaseUrl, currentProjectName, getDataStore, getToken, workItemUrl } from "../host";
import { isEffectivelyEnabled, loadSettings } from "../settings/activation-store";
import { readSidebarItems, readTitle, type SidebarItem } from "../api/sidebar-items-client";
import { Sidebar, type PanelChatProps, type SidebarBreakdownProps, type SidebarInsightsProps } from "./Sidebar";
import { lazyTab } from "./lazy-tab";
import { openFeedback } from "../feedback-open";
import { LoadError, errorText } from "../ui/load-error";
import { RetryError } from "../ui/retry-error";
import type { PanelChatConfig } from "./panel-chat-entry";
import type { BreakdownConfig } from "./breakdown-entry";
import { foreignItems, joinIds, parsePanelConfig, type PanelConfig } from "./panel-logic";
import { fill, t } from "../i18n/en-insights-panel";

// The Boardmate sidebar (M1–M3): opened from the Boardmate menu item (board cards, backlog rows, query results, the
// form's toolbar menu) and from the field panel's Insights row. The startup script is the shell: the configuration,
// the project's on/off, the work items (the header and the current-project rule), the header and the tabs.

// The tabs' content: ONE lazy chunk (tabs-entry.ts) for Chat, Insights and Break down, loaded when the first tab opens.
// Each tab still mounts only when it opens, so nothing is analyzed or generated before its tab opens. The chat's
// markdown renderer (its own chunk) is fetched before the chat shows, so restored responses don't flicker.
const LazyChat = lazyTab(async () => {
  const m = await import("./tabs-entry");
  await m.preloadChatText();
  return m.ConnectedPanelChat;
});
const TAB_TEXT = { loading: t("sidebar.tabLoading"), failed: t("sidebar.tabFailed") };
const LazyInsights = lazyTab(async () => (await import("./tabs-entry")).ConnectedInsights, TAB_TEXT);
const LazyBreakdown = lazyTab(async () => (await import("./tabs-entry")).ConnectedBreakdown, TAB_TEXT);

interface PanelProps {
  cfg: PanelConfig;
  items: SidebarItem[];
  /** The work items were read from ADO (the context pill's parent and children are known). */
  read: boolean;
  orgUrl: string | undefined;
  off: boolean;
  onPick: (id: number) => void;
}

function Panel({ cfg, items, read, orgUrl, off, onPick }: PanelProps) {
  const item = items[0]!;
  const many = items.length > 1;
  const [parentTitle, setParentTitle] = useState("");
  useEffect(() => {
    if (many || !item.parentId || !orgUrl) return;
    void readTitle(item.parentId, item.project, { adoBaseUrl: orgUrl, getToken }).then(setParentTitle);
  }, []);
  // The tabs' components are fixed for the panel's lifetime (Root re-keys Panel when the selection changes).
  const { Chat, Insights, Breakdown } = useMemo(() => {
    const chatCfg: PanelChatConfig = {
      projectId: cfg.projectId,
      workItemId: item.id,
      title: item.title,
      ...(item.type ? { type: item.type } : {}),
      // Only the field panel can reload the form; from the form's toolbar menu the chat asks the user to reload the work
      // item, from a board, backlog or query to refresh the board.
      ...(!cfg.source && cfg.onItemChanged ? { onItemChanged: cfg.onItemChanged } : {}),
      ...(cfg.source && cfg.source !== "form" ? { boardNotice: true } : {}),
      ...(read && !many ? { related: { ...(item.parentId ? { parentId: item.parentId } : {}), children: item.children } } : {}),
      ...(many ? { selection: items.map((x) => ({ id: x.id, title: x.title || `#${x.id}`, type: x.type })) } : {}),
    };
    const breakdownCfg: BreakdownConfig = { projectId: cfg.projectId, parentId: item.id, parentType: item.type, orgUrl, off };
    return {
      Chat: (p: PanelChatProps) => <LazyChat cfg={chatCfg} orgUrl={orgUrl} ask={p.ask} onItemWritten={p.onItemWritten} off={p.off} />,
      Insights: (p: SidebarInsightsProps) => <LazyInsights cfg={cfg} item={item} orgUrl={orgUrl} off={off} {...p} />,
      Breakdown: (p: SidebarBreakdownProps) => <LazyBreakdown cfg={breakdownCfg} onCreated={p.onCreated} />,
    };
  }, []);
  return (
    <Sidebar
      items={items}
      parentTitle={parentTitle}
      source={cfg.source}
      total={cfg.total}
      initialTab={cfg.tab}
      workItemUrl={(id) => (orgUrl ? workItemUrl(orgUrl, cfg.projectId, id) : undefined)}
      Chat={Chat}
      Insights={Insights}
      Breakdown={Breakdown}
      off={off}
      onPick={onPick}
      onEscape={cfg.close ? () => cfg.close?.() : undefined}
      onFeedback={() => void openFeedback("sidebar").catch(() => {})}
    />
  );
}

type Loaded = { cfg: PanelConfig; items: SidebarItem[]; read: boolean; orgUrl: string | undefined; off: boolean };

/** Several work items → a chip opens the sidebar on one of them (on Insights, which works on one at a time). */
function Root({ loaded }: { loaded: Loaded }) {
  const [picked, setPicked] = useState<number | null>(null);
  const items = picked ? loaded.items.filter((x) => x.id === picked) : loaded.items;
  const cfg: PanelConfig = picked ? { ...loaded.cfg, workItemId: picked, workItemIds: [picked], tab: "insights", total: 1 } : loaded.cfg;
  return <Panel key={items.map((x) => x.id).join("-")} {...loaded} cfg={cfg} items={items} onPick={setPicked} />;
}


/** When the work items can't be read, the field panel still opens on what it sent (its own form's work item). */
function fallbackItem(cfg: PanelConfig, project: string): SidebarItem {
  return { id: cfg.workItemId, title: cfg.title, type: cfg.type ?? "", state: "", iteration: "", project, children: 0 };
}

function Loader() {
  const [ready, setReady] = useState<Loaded | { foreign: number[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The project's settings couldn't be read: an error with Try again, and nothing is analyzed or sent (rule 18).
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    void (async () => {
      try {
        await initSdk({ reportsLoad: true });
        // From the menu's or the field panel's iframe via the host: validated before anything is used.
        const cfg = parsePanelConfig(SDK.getConfiguration());
        if (!cfg) throw new Error(t("insights.badConfig"));
        // On/off for the project, read before anything is analyzed. A read error is never read as on (fail closed).
        const [orgUrl, on] = await Promise.all([
          adoOrgBaseUrl().catch(() => undefined),
          Promise.resolve()
            .then(getDataStore)
            .then((ds) => loadSettings(ds, cfg.projectId))
            // The organization's language before anything with text renders (no English flash).
            .then(async (s) => {
              await applyLanguage(s.language ?? "en", () => import("../i18n/sv/insights"));
              return isEffectivelyEnabled(s, cfg.projectId);
            })
            .then(
              (value) => ({ value }),
              (e: unknown) => ({ failed: errorText(e) }),
            ),
        ]);
        if ("failed" in on) {
          // The page itself loaded: it shows the error and the retry instead of the panel.
          setSettingsError(on.failed);
          SDK.notifyLoadSucceeded();
          return;
        }
        const project = currentProjectName();
        // The header's data and the current-project check, with the user's own token.
        const items = orgUrl ? await readSidebarItems(cfg.workItemIds, { adoBaseUrl: orgUrl, getToken }).catch(() => null) : null;
        if (!items?.length && cfg.source) throw new Error(t("sidebar.readFailed"));
        // Current-project rule (owner decision 2026-10-27): work items from another project load nothing.
        const foreign = items && project ? foreignItems(items, project) : [];
        setReady(
          foreign.length > 0
            ? { foreign }
            : { cfg, items: items?.length ? items : [fallbackItem(cfg, project)], read: !!items?.length, orgUrl, off: !on.value },
        );
        SDK.notifyLoadSucceeded();
      } catch (e) {
        // The panel must not stay empty: show the error and tell ADO the load failed.
        const message = errorText(e);
        setError(message);
        try {
          SDK.notifyLoadFailed(message);
        } catch {
          // without a handshake there's no host to tell
        }
      }
    })();
  }, [retry]);
  if (error) return <LoadError message={error} />;
  if (settingsError) {
    return (
      <RetryError
        message={settingsError}
        onRetry={() => {
          setSettingsError(null);
          setRetry((r) => r + 1);
        }}
      />
    );
  }
  if (!ready) return null;
  if ("foreign" in ready) {
    return (
      <p role="alert" className="insp-foreign">
        {ready.foreign.length === 1
          ? fill(t("sidebar.otherProject"), { id: ready.foreign[0]! })
          : fill(t("sidebar.otherProjects"), { ids: joinIds(ready.foreign) })}
      </p>
    );
  }
  return <Root loaded={ready} />;
}

render(<Loader />, document.getElementById("root")!);
