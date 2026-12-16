import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { ConnectionGate } from "../ai-connection/ConnectionGate";
import type { ConnectionStore } from "../ai-connection/connection";
import { hostConnectionStore } from "../ai-connection/connection-store";
import { clientTimeLabel } from "../chat/greeting";
import type { ClientFeature } from "@boardmate/shared";
import type { PanelChatSetup } from "../insights/PanelChat";
import { LOCAL_HUB_CHAT_FEATURES, localChatStream, type LocalChatDeps } from "../chat-local/local-chat";
import { CONNECTION as T } from "../i18n/en-connection";

// The hub's and the sidebar's chat start once this user has a connection, and their answers come
// straight from the AI service.

export interface LocalChatEntryProps {
  projectId: string;
  projectName?: string;
  session: { getToken: () => Promise<string>; getAdoUrls: LocalChatDeps["getAdoUrls"]; org: { id: string; name: string }; user: { id: string; displayName?: string; uniqueName?: string } };
  /** The project settings the chat reads (chat-local/settings-readers.ts in the app). */
  readers: Pick<LocalChatDeps, "readProjectContext" | "readFieldRoles" | "readCapabilities" | "readCodeSettings">;
  /** The sidebar's run also sends "Help me" and the selected work items (PanelRunExtras); the hub's never does. */
  children: (run: PanelChatSetup["run"]) => ComponentChildren;
  /** The hub has no margin of its own around the gate's screens; the sidebar has. */
  framed?: boolean;
  /** The cards the chat renders; the hub's by default. */
  features?: readonly ClientFeature[];
  store?: ConnectionStore;
  stream?: typeof localChatStream;
}

export function LocalChatEntry({ framed = false, projectId, projectName, session, readers, children, features = LOCAL_HUB_CHAT_FEATURES, store = hostConnectionStore(), stream = localChatStream }: LocalChatEntryProps) {
  const [stableStore] = useState(store);
  const [declined, setDeclined] = useState(false);
  if (declined) {
    const off = <p className="ps-muted">{T.chatOff}</p>;
    return framed ? <div className="aic-frame">{off}</div> : off;
  }
  return (
    <ConnectionGate store={stableStore} onCancel={() => setDeclined(true)} framed={framed}>
      {(connection) =>
        children((messages, signal, extras) =>
          stream(
            {
              projectId,
              messages,
              clientFeatures: [...features],
              ...(projectName ? { projectName } : {}),
              ...(extras?.invalidatePaths ? { invalidatePaths: true } : {}),
              clientTime: clientTimeLabel(new Date()),
              ...(extras ? { recentRefs: extras.recentRefs } : {}),
              ...(extras?.mentionedPeople?.length ? { mentionedPeople: extras.mentionedPeople } : {}),
              ...(extras?.insightsHelp ? { insightsHelp: extras.insightsHelp } : {}),
              ...(extras?.selectedItems?.length ? { selectedItems: extras.selectedItems } : {}),
            },
            {
              connection,
              getToken: session.getToken,
              getAdoUrls: session.getAdoUrls,
              orgName: session.org.name,
              orgId: session.org.id,
              user: session.user,
              ...readers,
              signal,
            },
          ),
        )
      }
    </ConnectionGate>
  );
}
