import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import * as SDK from "azure-devops-extension-sdk";
import { ConnectionGate } from "../ai-connection/ConnectionGate";
import { hostConnectionStore } from "../ai-connection/connection-store";
import { loadProjectContext } from "../context/project-context-store";
import { localRunComplete } from "../fields-local/LocalRunGate";
import { getDataStore, getToken, pageAdoUrls } from "../host";
import { currentOrg, currentUser } from "../host-session";
import { LOCAL_GATES as T } from "../i18n/en-local-gates";
import type { InsightsCalls } from "../insights/insights-entry";
import { loadFieldRoles, loadInsightsSettings } from "../settings/settings-store";
import { localAnalyzeInsights, localInsightsRules, type LocalInsightsDeps } from "./local-insights";

// The sidebar's Insights tab bound to this iframe's user, organization and AI connection. A lazy
// chunk, so the sidebar's startup script carries none of it.

function deps(): LocalInsightsDeps {
  const org = currentOrg();
  return {
    session: { orgName: org.name, orgId: org.id, user: currentUser() },
    getToken,
    getAdoUrls: pageAdoUrls,
    extensionId: SDK.getExtensionContext().extensionId,
    readSettings: async (projectId) => loadInsightsSettings(await getDataStore(), projectId),
    readFieldRoles: async (projectId) => loadFieldRoles(await getDataStore(), projectId),
    readProjectContext: async (projectId) => loadProjectContext(await getDataStore(), projectId),
  };
}

const store = hostConnectionStore();

/** The rule checks for the work item's Insights row: no AI, so no connection needed. Any error gives null. */
export const insightsRules = (projectId: string, workItemId: number) => localInsightsRules(projectId, workItemId, deps());

/** The tab starts once this user has an accepted connection: the analysis runs as the tab opens. */
export function LocalInsightsGate({ children }: { children: (calls: InsightsCalls) => ComponentChildren }) {
  const [declined, setDeclined] = useState(false);
  if (declined) return <p className="ps-muted" role="status">{T.insightsOff}</p>;
  return (
    <ConnectionGate store={store} onCancel={() => setDeclined(true)}>
      {(connection) => {
        const run = localRunComplete(connection);
        return children({
          fetchRules: (p, id) => localInsightsRules(p, id, deps()),
          analyze: (p, id) => localAnalyzeInsights(p, id, { ...deps(), connection }),
          stream: (req) => run(req, new AbortController().signal),
        });
      }}
    </ConnectionGate>
  );
}
