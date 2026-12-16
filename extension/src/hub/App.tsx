import type { CustomFieldProposal } from "@boardmate/shared/src/custom-fields";
import { useRef, useState } from "preact/hooks";
import type {
  CreateProposal,
  CreateWorkItemResponse,
  LinkProposal,
  NodeProposal,
  PathRef,
  WorkItemRef,
} from "@boardmate/shared";
import { lazyCard } from "../chat/lazy";
import { ChatPanel, type ChatPanelProps, type ChatProposal } from "../chat/ChatPanel";
import type { CreatedNode } from "../api/node-writer";
import type { ReadCurrent } from "../chat/FieldProposalCard";
import { ChatIcon, ContextIcon, HelpIcon, PromptsIcon, SettingsIcon } from "../ui/icons";
import { t } from "../i18n/en-hub";
import { HubNav, type HubNavItem, type HubNavLink } from "./HubNav";

type View = "chat" | "context" | "help";

const ITEMS: HubNavItem[] = [
  { id: "chat", icon: <ChatIcon />, title: t("hub.chat"), description: t("hub.chatDesc") },
  { id: "context", icon: <ContextIcon />, title: t("hub.context"), description: t("hub.contextDesc") },
  { id: "help", icon: <HelpIcon />, title: t("hub.help"), description: t("hub.helpDesc") },
];

// Project context is lazy code in the hub's shared lazy chunk (lazy-clients, with the question card).
const ProjectContextTab = lazyCard(async () => ({ default: (await import("./lazy-clients")).ProjectContextTab }));
// Help has its own chunk, not lazy-clients: that one loads when the chat opens, so every hub visit would pay for Help.
const HelpView = lazyCard(async () => ({ default: (await import("../help/HelpView")).HelpView }));

/** The project settings URL with the Prompt templates tab selected (settings/index reads `tab`). */
export function templatesUrl(settingsUrl: string): string {
  return `${settingsUrl}${settingsUrl.includes("?") ? "&" : "?"}tab=templates`;
}

export interface AppProps {
  /** The project's name (for the chat's welcome). */
  projectName?: string;
  projectId: string;
  initialContext: string;
  /** Opens the test steps dialog (a test case card's "Test steps"). */
  onOpenTestSteps?: (id: number) => void;
  run: ChatPanelProps["run"];
  onApproveProposal: (p: ChatProposal) => Promise<WorkItemRef | null | void>;
  /** Reads a field's live value for the field card's "Show current" (the user's token). */
  onReadCurrent?: ReadCurrent;
  /** Creates an approved create suggestion from the chat (the user's token). */
  onCreateWorkItem?: (p: CreateProposal) => Promise<CreateWorkItemResponse>;
  /** The project's iteration/area tree for the create card's pickers (the user's token). */
  loadPaths?: ChatPanelProps["loadPaths"];
  suggestWorkItems?: ChatPanelProps["suggestWorkItems"];
  suggestPeople?: ChatPanelProps["suggestPeople"];
  /** The chat's storage (sessionStorage), loaded by the hub before the chat shows. */
  chatStore?: ChatPanelProps["store"];
  /** Writes an approved link from the chat (ADO REST, the user's token). */
  onApplyLink?: (p: LinkProposal) => Promise<void>;
  onApplyCustomField?: (p: CustomFieldProposal) => Promise<unknown>;
  reachCards?: ChatPanelProps["reachCards"];
  questionCard?: ChatPanelProps["questionCard"];
  /** Creates an approved iteration/area from the chat (ADO REST, the user's token). */
  onCreateNode?: (p: NodeProposal, team: string | undefined, beforeSend: () => boolean) => Promise<CreatedNode>;
  onSaveContext: (text: string) => Promise<void>;
  settingsUrl: string;
  /** The model configured in settings (if known), for the label before the first response. */
  configuredModel?: string;
  workItemUrl?: (id: number) => string;
  /** Link targets for known iteration/area paths in the chat. */
  pathUrl?: (ref: PathRef, defaultTeam: string | undefined) => string | undefined;
  /** The organization's root URL (the source chips' link check for wiki/repo). */
  orgUrl?: string;
  /** Boardmate is off for the project: the chat shows the notice and its input is disabled. */
  projectOff?: boolean;
  /** Opens the Send feedback dialog. */
  onFeedback?: () => void;
  /** The extension's version, shown in Help. */
  version?: string;
  /** `?view=` from the host page URL: "context" opens Project context (the link from the project settings' templates). */
  initialView?: string;
}

export function App({
  initialContext,
  onSaveContext,
  settingsUrl,
  configuredModel,
  initialView,
  onFeedback,
  version,
  chatStore,
  // Everything else goes to the chat as it is (one spread instead of each prop by name: the hub's initial script).
  ...chat
}: AppProps) {
  const [active, setActive] = useState<View>(initialView === "context" ? "context" : "chat");
  const [context, setContext] = useState(initialContext);
  // Set once the tab has been shown; from then on it stays mounted.
  const contextOpened = useRef(false);
  if (active === "context") contextOpened.current = true;

  const links: HubNavLink[] = settingsUrl
    ? [
        { href: templatesUrl(settingsUrl), label: t("hub.templates"), icon: <PromptsIcon /> },
        { href: settingsUrl, label: t("hub.settings"), icon: <SettingsIcon /> },
      ]
    : [];

  return (
    <HubNav items={ITEMS} active={active} onSelect={(id) => setActive(id as View)} links={links} onFeedback={onFeedback}>
      {/* Always mounted (never conditionally {active === "chat" && ...}) so
          the conversation survives tab switches — ChatPanel keeps its whole
          history in local state, which would otherwise reset on remount.
          Navigating to another ADO page unloads the whole iframe; that's why
          ChatPanel also saves the chat per project in sessionStorage. */}

      <div className="hub-chat" style={{ display: active === "chat" ? undefined : "none" }}>
        <ChatPanel
          {...chat}
          store={chatStore}
          hasProjectContext={context.trim() !== ""}
          onOpenContext={() => setActive("context")}
          initialModel={configuredModel}
          settingsUrl={settingsUrl || undefined}
        />
      </div>

      {/* Mounted on the first visit and then kept (hidden), like the chat: an unsaved draft survives a tab switch. */}
      {contextOpened.current && (
        <div className="hub-context" style={{ display: active === "context" ? undefined : "none" }}>
          <ProjectContextTab
            initialText={context}
            onSave={async (text: string) => {
              await onSaveContext(text);
              // The chat's pill reads App's copy.
              setContext(text);
            }}
          />
        </div>
      )}

      {active === "help" && (
        <HelpView
          onOpenView={(view) => {
            setActive(view);
            // The clicked button is about to go, so focus would fall to the page. After the render, when the chat shows.
            setTimeout(() => {
              const input = view === "chat" && document.querySelector<HTMLElement>(".hub-chat textarea:not(:disabled)");
              (input || document.querySelector<HTMLElement>(".hub-content"))?.focus();
            });
          }}
          onFeedback={onFeedback}
          version={version}
        />
      )}
    </HubNav>
  );
}
