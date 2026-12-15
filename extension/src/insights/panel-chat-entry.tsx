import { useMemo } from "preact/hooks";
import type { PathRef, RecentRef } from "@boardmate/shared";
import { adoOrgBaseUrl, getProjectSettingsUrl, currentProjectName, getToken, pathUrl as buildPathUrl, workItemUrl as buildWorkItemUrl } from "../host";
import { lazyCard } from "../chat/lazy";
import { adoHandlers } from "../hub/ado-access";
import { lazyPanel } from "../settings/lazy-panel";
import type { LocalPanelCalls } from "../chat-local/panel-host";
import { PanelChat, type PanelChatSetup } from "./PanelChat";
import type { PanelChatProps } from "./Sidebar";
import { PROJECT_NOT_ENABLED } from "../api/project-off";
export { preloadChatText } from "../chat/ChatPanel";

/** The chat waits for this user's AI connection (a lazy chunk). */
const LocalPanelChatGate = lazyPanel<{ projectId: string; children: (calls: LocalPanelCalls) => import("preact").ComponentChildren }>(() =>
  import("../chat-local/panel-host").then((m) => m.LocalPanelChatGate),
);

// The sidebar's chat tab: Azure DevOps and the AI service from the browser, the same calls as the hub (hub/local-hub.tsx),
// with the work item as the starting point. The whole module is ONE lazy chunk (loaded when the tab opens).

export interface PanelChatConfig {
  projectId: string;
  workItemId: number;
  title: string;
  type?: string;
  onItemChanged?: () => Promise<unknown>;
  /** The context pill's parent and children (read by the sidebar with the header). */
  related?: { parentId?: number; children: number };
  /** Several selected work items (M3). */
  selection?: RecentRef[];
  /** Opened from a menu: writes ask the user to refresh the board. */
  boardNotice?: boolean;
}

type Props = { cfg: PanelChatConfig; orgUrl: string | undefined } & PanelChatProps;

/** What the chat gets from the browser. */
type Calls = Pick<PanelChatSetup, "run"> & Pick<LocalPanelCalls, "onCreateWorkItem" | "loadPaths" | "suggestWorkItems" | "suggestPeople">;

/** Off for the project: the chat's notice with its input disabled, and no connection asked for. */
const offCalls: Calls = {
  // The input is disabled, so nothing is sent.
  run: async function* () {
    return;
  },
  onCreateWorkItem: () => Promise.reject(new Error(PROJECT_NOT_ENABLED)),
  loadPaths: () => Promise.resolve(null),
  suggestWorkItems: () => Promise.resolve([]),
  suggestPeople: () => Promise.resolve([]),
};

/** The chat with the browser's calls: it waits for this user's AI connection. */
export function ConnectedPanelChat(props: Props) {
  if (props.off) return <PanelChatWith {...props} calls={offCalls} />;
  return <LocalPanelChatGate projectId={props.cfg.projectId}>{(calls) => <PanelChatWith {...props} calls={calls} />}</LocalPanelChatGate>;
}

function PanelChatWith({ cfg, orgUrl, ask, onItemWritten, off, calls }: Props & { calls: Calls }) {
  const setup = useMemo((): PanelChatSetup => {
    const { projectId } = cfg;
    const ado = adoHandlers({ baseUrl: adoOrgBaseUrl, projectId, getToken });
    return {
      projectId,
      workItemId: cfg.workItemId,
      title: cfg.title,
      type: cfg.type,
      ...(typeof cfg.onItemChanged === "function" ? { onItemChanged: cfg.onItemChanged } : {}),
      ...(cfg.related ? { related: cfg.related } : {}),
      ...(cfg.selection && cfg.selection.length > 1 ? { selection: cfg.selection } : {}),
      ...(cfg.boardNotice ? { boardNotice: true } : {}),
      ...(onItemWritten ? { onItemWritten } : {}),
      run: calls.run,
      handlers: { ...ado, onCreateWorkItem: calls.onCreateWorkItem },
      chat: {
        // The off notice's link (Boardmate off for the project).
        settingsUrl: getProjectSettingsUrl(orgUrl) || undefined,
        ...(orgUrl
          ? {
              orgUrl,
              workItemUrl: (id: number) => buildWorkItemUrl(orgUrl, projectId, id),
              pathUrl: (ref: PathRef, team: string | undefined) => buildPathUrl(orgUrl, currentProjectName(), ref, team),
            }
          : {}),
        // Comments, artifact links, test suites, wiki pages and charts: the same lazy chunk as in the hub.
        reachCards: lazyCard(async () => ({ default: (await import("../chat/proposal-cards")).bindReachCards({ baseUrl: adoOrgBaseUrl, projectId, getToken }) })),
        suggestWorkItems: calls.suggestWorkItems,
        suggestPeople: calls.suggestPeople,
        loadPaths: calls.loadPaths,
      },
    };
  }, []);
  return <PanelChat setup={setup} ask={ask} off={off} />;
}
