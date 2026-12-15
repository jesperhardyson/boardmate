import type { ComponentChildren } from "preact";
import * as SDK from "azure-devops-extension-sdk";
import type { CompleteRequest, SseChunk } from "@boardmate/shared";
import { ConnectionGate } from "../ai-connection/ConnectionGate";
import { hostConnectionStore } from "../ai-connection/connection-store";
import type { KeyConnection } from "../ai-connection/connection";
import { loadProjectContext } from "../context/project-context-store";
import { getDataStore, getToken, pageAdoUrls } from "../host";
import { currentOrg, currentUser } from "../host-session";
import { loadDocCapabilities } from "../settings/settings-store";
import type { FieldRun } from "../workitem/field-actions";
import { localCompleteStream } from "./local-complete";

// A field suggestion starts once this user has a connection, and comes straight from the AI service.
// The gate only shows where the run would, so the list, Insights and the Steps row keep working without a key.

const store = hostConnectionStore();

export type RunComplete = (req: CompleteRequest, signal: AbortSignal) => AsyncIterable<SseChunk>;

/** The browser's /ai/complete for this iframe's user and organization. */
export function localRunComplete(connection: KeyConnection): RunComplete {
  const org = currentOrg();
  const { publisherId, extensionId } = SDK.getExtensionContext();
  return (req, signal) =>
    localCompleteStream(req, {
      connection,
      getToken,
      getAdoUrls: pageAdoUrls,
      session: { orgName: org.name, orgId: org.id, user: currentUser() },
      extension: { publisherId, extensionId },
      readProjectContext: async (projectId) => loadProjectContext(await getDataStore(), projectId),
      readCapabilities: async (projectId) => loadDocCapabilities(await getDataStore(), projectId),
      signal,
    });
}

export interface LocalRunGateProps {
  onCancel: () => void;
  children: (run: FieldRun) => ComponentChildren;
  /** The panel's run, with the suggestion taken from `runComplete`. */
  makeRun: (runComplete: RunComplete) => FieldRun;
}

export function LocalRunGate({ onCancel, children, makeRun }: LocalRunGateProps) {
  return (
    <ConnectionGate store={store} onCancel={onCancel}>
      {(connection) => children(makeRun(localRunComplete(connection)))}
    </ConnectionGate>
  );
}
