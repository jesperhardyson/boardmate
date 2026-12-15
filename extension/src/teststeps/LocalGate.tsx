import type { ComponentChildren } from "preact";
import type { TestStepsResponse } from "@boardmate/shared/src/dto";
import { ConnectionGate } from "../ai-connection/ConnectionGate";
import { hostConnectionStore } from "../ai-connection/connection-store";
import { suggestTestStepsLocally } from "./local-test-steps";

// The dialog starts once this user has a connection, and its suggestion comes straight from the AI service.

const store = hostConnectionStore();

export interface LocalGateProps {
  projectId: string;
  workItemId: number;
  adoBaseUrl: string;
  getToken: () => Promise<string>;
  onCancel: () => void;
  children: (suggest: (signal: AbortSignal) => Promise<TestStepsResponse>) => ComponentChildren;
}

export function LocalGate({ projectId, workItemId, adoBaseUrl, getToken, onCancel, children }: LocalGateProps) {
  return (
    <ConnectionGate store={store} onCancel={onCancel}>
      {(connection) => children((signal) => suggestTestStepsLocally(projectId, workItemId, { connection, getToken, adoBaseUrl, signal }))}
    </ConnectionGate>
  );
}
