import "../ui/styles.css";
// Straight to Preact (not via compat): the hub then fits in the budget. StrictMode
// was a plain Fragment in compat and createRoot().render the same as render.
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { PathRef } from "@boardmate/shared";
import { initSdk } from "../sdk-init";
import { applyLanguage } from "../i18n/language";
import {
  currentProjectId,
  currentProjectName,
  getDataStore,
  getToken,
  adoOrgBaseUrl,
  adoOrgBaseUrlAtMount,
  getProjectSettingsUrl,
  getHostQueryParam,
  workItemUrl as buildWorkItemUrl,
  pathUrl as buildPathUrl,
  openQuestionsDialog,
} from "../host";
import { isEffectivelyEnabled, loadSettings } from "../settings/activation-store";
import { loadProjectContext, saveProjectContext } from "../context/project-context-store";
import { Spinner } from "../ui/Spinner";
import { LoadError, errorText } from "../ui/load-error";
import { t } from "../i18n/en-chat";
import { loadOnce } from "./load-once";
import type { ChatStore } from "../chat/chat-persistence";
import { preloadChatText } from "../chat/ChatPanel";
import { lazyCard } from "../chat/lazy";
import type { LocalHubProps } from "./local-hub";

/** The hub with its chat: a lazy chunk with the chat engine, so the startup script stays small. */
const LocalHub = lazyCard<LocalHubProps>(async () => ({ default: (await import("./local-hub")).LocalHub }));

// The question card and Project context are one shared lazy chunk.
const clients = () => import("./lazy-clients");


function Loader() {
  const [props, setProps] = useState<LocalHubProps | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        // The markdown renderer (lazy chunk) is fetched in parallel with the settings, so restored responses don't flicker.
        const textReady = preloadChatText();
        const ds = await getDataStore();
        const projectId = currentProjectId();
        const [settings, initialContext, orgUrl, chatStore, initialView] = await Promise.all([
          // A read error fails the load: the error shows and the chat sends nothing (rule 18), never "on".
          loadSettings(ds, projectId),
          loadProjectContext(ds, projectId),
          adoOrgBaseUrlAtMount(),
          // The chat's storage (lazy module) loads before the chat shows: the restore never flickers.
          // If it can't load, the chat still works, just without saved state.
          import("../chat/chat-persistence").then(
            (m): ChatStore => ({
              ...m.chatStore,
              // An error when the dialog opens shows as an uncaught error in the console (no content).
              openQuestions: openQuestionsDialog,
            }),
            () => undefined,
          ),
          // ?view=context: the project settings' link to Project context.
          getHostQueryParam("view"),
          textReady,
        ]);
        // The organization's language before anything with text renders (no English flash).
        await applyLanguage(settings.language ?? "en", () => import("../i18n/sv/hub"));
        // One instance of the write paths, loaded on first use.
        const ado = loadOnce(
          () => import("./ado-access").then((m) => m.adoHandlers({ baseUrl: adoOrgBaseUrl, projectId, getToken })),
          t("chat.writerLoadFailed"),
        );
        setProps({
          projectId,
          initialView,
          chatStore,
          projectName: currentProjectName(),
          initialContext,
          configuredModel: settings.model,
          // Boardmate off for the project: the chat shows the notice and its input is disabled.
          projectOff: !isEffectivelyEnabled(settings, projectId),
          settingsUrl: getProjectSettingsUrl(orgUrl),
          // Without a resolved ADO address (e.g. ADO Server), #id, paths and wiki/repo sources become text.
          ...(orgUrl ? {
            orgUrl,
            workItemUrl: (id: number) => buildWorkItemUrl(orgUrl, projectId, id),
            // Boards and queries are addressed by the project's NAME, not GUID.
            pathUrl: (ref: PathRef, team: string | undefined) => buildPathUrl(orgUrl, currentProjectName(), ref, team),
          } : {}),
          // The write paths to ADO load lazily: only when a suggestion is applied or read.
          onApproveProposal: async (p) => (await ado()).onApproveProposal(p),
          onReadCurrent: async (id, field) => (await ado()).onReadCurrent(id, field),
          onApplyLink: async (p) => (await ado()).onApplyLink(p),
          onApplyCustomField: async (p) => (await ado()).onApplyCustomField(p),
          onCreateNode: async (p, team, beforeSend) => (await ado()).onCreateNode(p, team, beforeSend),
          // Comments, artifact links, test suites, wiki pages and charts: the cards and their writers are one lazy chunk.
          reachCards: lazyCard(async () => ({ default: (await import("../chat/proposal-cards")).bindReachCards({ baseUrl: adoOrgBaseUrl, projectId, getToken }) })),
          // The assistant's structured questions (ask_user): a lazy part of its own, only in the hub.
          questionCard: lazyCard(async () => ({ default: (await clients()).QuestionCard })),
          onSaveContext: async (text) => {
            const ds2 = await getDataStore();
            await saveProjectContext(ds2, projectId, text);
          },
        });
      } catch (e) {
        // Without the catch the spinner spins forever (e.g. settings that can't be read).
        setError(errorText(e));
      }
    })();
  }, []);

  if (error) return <LoadError message={error} />;
  if (!props) return <Spinner />;

  return <LocalHub {...props} />;
}

void initSdk().then(() => {
  const root = document.getElementById("root");
  if (root) render(<Loader />, root);
});
