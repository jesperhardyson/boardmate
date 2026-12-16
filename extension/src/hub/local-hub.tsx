import { currentProjectName, extensionVersion, getToken, pageAdoUrls } from "../host";
import { openTestStepsDialog } from "../host-panel";
import { currentOrg, currentUser } from "../host-session";
import { App, type AppProps } from "./App";
import { useMemo } from "preact/hooks";
import { localSuggestions } from "../chat-local/local-suggest";
import { LocalChatEntry } from "./local-chat-entry";
import { localCreateWorkItem, localProjectPaths, type LocalWritesDeps } from "../chat-local/local-writes";
import { chatSettingsReaders } from "../chat-local/settings-readers";
import { PROJECT_NOT_ENABLED } from "../api/project-off";

/** What the hub's startup script reads; the chat's calls to Azure DevOps and the AI service are added here. */
export type LocalHubProps = Omit<AppProps, "run" | "version" | "onCreateWorkItem" | "loadPaths" | "suggestWorkItems" | "suggestPeople" | "onOpenTestSteps" | "onFeedback">;

/** The hub with its chat in the browser: it waits for this user's AI connection (a lazy chunk with the chat engine). */
export function LocalHub(props: LocalHubProps) {
  const writes = useMemo((): LocalWritesDeps => {
    const org = currentOrg();
    return { getToken, getAdoUrls: pageAdoUrls, orgName: org.name, orgId: org.id, userId: currentUser().id, readFieldRoles: chatSettingsReaders.readFieldRoles };
  }, []);
  const suggestions = useMemo(
    () => localSuggestions({ getToken, getAdoUrls: pageAdoUrls, org: currentOrg(), user: currentUser(), projectId: props.projectId, projectName: currentProjectName() }),
    [props.projectId],
  );
  const hub = (run: AppProps["run"]) => (
    <App
      {...props}
      {...suggestions}
      version={extensionVersion()}
      // Only after the user clicks Create in the card; checked again against the project before it is written.
      onCreateWorkItem={(p) =>
        // A card still on screen after the project was turned off creates nothing.
        props.projectOff ? Promise.reject(new Error(PROJECT_NOT_ENABLED)) : localCreateWorkItem({ ...p, projectId: props.projectId }, writes)
      }
      loadPaths={(kind) => localProjectPaths(props.projectId, kind, writes)}
      onOpenTestSteps={(workItemId) => void openTestStepsDialog({ projectId: props.projectId, workItemId }).catch(() => {})}
      onFeedback={() => void import("../feedback-open").then((m) => m.openFeedback("hub")).catch(() => {})}
      run={run}
    />
  );
  // Off for the project: the chat's notice with its input disabled, and no connection asked for.
  if (props.projectOff) return hub(offRun);
  return (
    <LocalChatEntry
      framed
      projectId={props.projectId}
      projectName={currentProjectName()}
      session={{ getToken, getAdoUrls: pageAdoUrls, org: currentOrg(), user: currentUser() }}
      readers={chatSettingsReaders}
    >
      {hub}
    </LocalChatEntry>
  );
}

/** The input is disabled while the project is off, so nothing is sent. */
async function* offRun(): ReturnType<AppProps["run"]> {
  return;
}
