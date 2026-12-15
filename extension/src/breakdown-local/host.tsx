import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import * as SDK from "azure-devops-extension-sdk";
import type { CreateChildrenResponse } from "@boardmate/shared";
import { ConnectionGate } from "../ai-connection/ConnectionGate";
import { hostConnectionStore } from "../ai-connection/connection-store";
import type { ChildGeneratorProps } from "../childgen/ChildGenerator";
import { getDataStore, getToken, pageAdoUrls } from "../host";
import { currentOrg, currentUser } from "../host-session";
import { LOCAL_GATES as T } from "../i18n/en-local-gates";
import { loadFieldRoles } from "../settings/settings-store";
import { localChildTypePairs, localCreateChildren, localGenerateStream, type LocalBreakdownDeps } from "./local-breakdown";

// Break down bound to this iframe's user, organization and extension. A lazy chunk, so the pages'
// startup scripts carry none of it.

function deps(): LocalBreakdownDeps {
  const org = currentOrg();
  return {
    session: { orgName: org.name, orgId: org.id, user: currentUser() },
    getToken,
    getAdoUrls: pageAdoUrls,
    extensionId: SDK.getExtensionContext().extensionId,
    // The same document the settings page writes (childgen/type-pairs-store.ts).
    readGeneratorDoc: async (projectId) => (await getDataStore()).getValue<unknown>(`childgen:${projectId}`),
    readFieldRoles: async (projectId) => loadFieldRoles(await getDataStore(), projectId),
  };
}

export const childTypePairs = (projectId: string) => localChildTypePairs(projectId, deps());

const store = hostConnectionStore();

export interface LocalBreakdownGateProps {
  projectId: string;
  parentId: number;
  parentType: string;
  children: (calls: Pick<ChildGeneratorProps, "generate" | "create">) => ComponentChildren;
}

/** The generator starts once this user has an accepted connection; creating uses only the user's own token. */
export function LocalBreakdownGate({ projectId, parentId, parentType, children }: LocalBreakdownGateProps) {
  const [declined, setDeclined] = useState(false);
  if (declined) return <p className="ps-muted" role="status">{T.breakdownOff}</p>;
  return (
    <ConnectionGate store={store} onCancel={() => setDeclined(true)}>
      {(connection) =>
        children({
          generate: (childType, focus, signal) => localGenerateStream({ projectId, parentId, parentType, childType, focus }, { ...deps(), connection, signal }),
          create: (childType, items): Promise<CreateChildrenResponse> => localCreateChildren({ projectId, parentId, parentType, childType, items }, deps()),
        })
      }
    </ConnectionGate>
  );
}
