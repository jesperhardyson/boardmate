import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";
import type { CreateProposal, CreateWorkItemResponse, PersonRef, ProjectPathsResponse, WorkItemRef } from "@boardmate/shared";
import { currentProjectName, getToken, pageAdoUrls } from "../host";
import { currentOrg, currentUser } from "../host-session";
import { LocalChatEntry } from "../hub/local-chat-entry";
import type { PanelChatSetup } from "../insights/PanelChat";
import { LOCAL_CHAT_FEATURES } from "./local-chat";
import { localSuggestions } from "./local-suggest";
import { localCreateWorkItem, localProjectPaths, type LocalWritesDeps } from "./local-writes";
import { chatSettingsReaders } from "./settings-readers";

// The sidebar's chat with its calls in the browser (its own chunk, loaded when the chat tab opens). Like
// the hub's: it waits for this user's AI connection, and nothing is written before the user approves a card.

/** What the sidebar's chat gets from the browser. */
export interface LocalPanelCalls {
  run: PanelChatSetup["run"];
  onCreateWorkItem: (p: CreateProposal) => Promise<CreateWorkItemResponse>;
  loadPaths: (kind: "iteration" | "area") => Promise<ProjectPathsResponse | null>;
  suggestWorkItems: (q: string) => Promise<WorkItemRef[]>;
  suggestPeople: (q: string) => Promise<PersonRef[]>;
}

export function LocalPanelChatGate({ projectId, children }: { projectId: string; children: (calls: LocalPanelCalls) => ComponentChildren }) {
  const fixed = useMemo(() => {
    const org = currentOrg();
    const user = currentUser();
    const writes: LocalWritesDeps = { getToken, getAdoUrls: pageAdoUrls, orgName: org.name, orgId: org.id, userId: user.id, readFieldRoles: chatSettingsReaders.readFieldRoles };
    return {
      session: { getToken, getAdoUrls: pageAdoUrls, org, user },
      onCreateWorkItem: (p: CreateProposal) => localCreateWorkItem({ ...p, projectId }, writes),
      loadPaths: (kind: "iteration" | "area") => localProjectPaths(projectId, kind, writes),
      ...localSuggestions({ getToken, getAdoUrls: pageAdoUrls, org, user, projectId, projectName: currentProjectName() }),
    };
  }, []);
  return (
    <LocalChatEntry
      projectId={projectId}
      projectName={currentProjectName()}
      session={fixed.session}
      readers={chatSettingsReaders}
      // The sidebar renders no question card.
      features={LOCAL_CHAT_FEATURES}
    >
      {(run) =>
        children({
          run,
          onCreateWorkItem: fixed.onCreateWorkItem,
          loadPaths: fixed.loadPaths,
          suggestWorkItems: fixed.suggestWorkItems,
          suggestPeople: fixed.suggestPeople,
        })
      }
    </LocalChatEntry>
  );
}
