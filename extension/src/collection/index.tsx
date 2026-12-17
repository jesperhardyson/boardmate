import { render } from "preact";
// First, so the page's own styles (lazy panels and org-settings.css) win at equal specificity.
import "../ui/styles.css";
import { useEffect, useMemo, useState } from "preact/hooks";
import { initSdk } from "../sdk-init";
import { applyLanguage } from "../i18n/language";
import type { UiLanguage } from "@boardmate/shared/src/ui-language";
import { currentProjectId, getDataStore, adoOrgBaseUrl, getToken, getHostQueryParam, extensionDataManager, isDocumentMissing, manageTemplatesUrl, pageAdoUrls } from "../host";
import { pageEnvironment } from "../org-header";
import * as SDK from "azure-devops-extension-sdk";
import { localTrialRun } from "../fields-local/lazy-trial-run";
import { getTemplateStore } from "../host-templates";
import { CollectionSettings, type CollectionSettingsProps } from "./collection-settings";
import { Spinner } from "../ui/Spinner";
import { LoadError, errorText } from "../ui/load-error";
import { loadSettings, saveSettings } from "../settings/settings-store";
import type { StoredPromptTemplate } from "../prompts/template-store";
import type { TemplateWriteOps } from "../prompts/TemplatesPanel";
import { listProjects, type AdoProject } from "../api/projects-client";
import { loadOverview, scopeFromSettings, scopeToSettings, type OrgScope } from "./org-overview";
import { hostConnectionStore } from "../ai-connection/connection-store";
import { parsePersonalConnection, parseSharedConnection } from "../ai-connection/connection";

// The organization's settings: reads the scope, the project list and the templates and gives the shell the write paths.
// The project overview is read from the collection's documents; everything only the panels' content needs loads lazily.

interface State {
  initialTab?: string;
  scope: OrgScope;
  /** The scope has been saved at least once (the setup checklist's step 2). */
  scopeChosen: boolean;
  language: UiLanguage;
  availableProjects: AdoProject[];
  orgBaseUrl?: string;
  orgTemplates: StoredPromptTemplate[];
}

/** The AI connection (Extension Data): the shared key for everyone and this user's own key. */
const connectionStore = hostConnectionStore();
const loadAiSetup: CollectionSettingsProps["loadAiSetup"] = async () => {
  const [shared, personal] = await Promise.all([connectionStore.readShared(), connectionStore.readPersonal()]);
  const s = parseSharedConnection(shared);
  return { shared: s ? { provider: s.provider, model: s.model, hasKey: s.apiKey !== "", baseUrl: s.baseUrl } : null, personal: parsePersonalConnection(personal) !== null };
};

/** The environment probes (lazy code): the token goes only to the page's own ADO addresses (on Server exactly the
 * collection URL). No address → nothing is requested and the rows say so. */
const loadEnvironment: CollectionSettingsProps["loadEnvironment"] = async () => {
  const [{ checkEnvironment }, urls] = await Promise.all([
    import("./environment-check"),
    // pageAdoUrls can throw before its promise exists (the SDK's host unreadable): treat that as no address.
    (async () => pageAdoUrls())().catch(() => null),
  ]);
  return checkEnvironment({ urls, getToken, fetchFn: fetch });
};

function App() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reloadTemplates(): Promise<void> {
    const orgTemplates = await (await getTemplateStore()).listOrgTemplates();
    setState((prev) => (prev ? { ...prev, orgTemplates } : prev));
  }

  useEffect(() => {
    void (async () => {
      try {
        const ds = await getDataStore();
        const store = await getTemplateStore();
        const orgBaseUrl = await adoOrgBaseUrl().catch(() => undefined);
        const [s, orgTemplates, availableProjects, initialTab] = await Promise.all([
          loadSettings(ds, currentProjectId()),
          store.listOrgTemplates(),
          // No resolved ADO address (Server) → no list, never a guessed host.
          (orgBaseUrl ? listProjects({ adoBaseUrl: orgBaseUrl, getToken }) : Promise.resolve([])).catch(() => [] as AdoProject[]),
          getHostQueryParam("tab"),
        ]);
        // The organization's language before anything with text renders (no English flash).
        await applyLanguage(s.language ?? "en", () => import("../i18n/sv/collection"));
        setState({
          initialTab,
          scope: scopeFromSettings(s),
          // enabledProjects is written with every save of the scope (scopeToSettings); older documents only had activateEverywhere.
          scopeChosen: s.activateEverywhere || s.enabledProjects !== undefined,
          language: s.language ?? "en",
          availableProjects, orgTemplates, ...(orgBaseUrl ? { orgBaseUrl } : {}) });
      } catch (e) {
        // Without the catch the spinner spins forever (e.g. settings that can't be read).
        setError(errorText(e));
      }
    })();
  }, []);

  const templateOps = useMemo<TemplateWriteOps>(
    () => ({
      onCreate: async (t) => {
        await (await getTemplateStore()).saveOrgTemplate(t);
        await reloadTemplates();
      },
      onUpdate: async (t) => {
        await (await getTemplateStore()).saveOrgTemplate(t);
        await reloadTemplates();
      },
      onDelete: async (id) => {
        await (await getTemplateStore()).deleteOrgTemplate(id);
        await reloadTemplates();
      },
      // The organization has no custom fields: the editor uses the standard fields (and "Other field").
      loadFields: async () => [],
    }),
    [],
  );

  // Trial run in a selected project, in the browser: the same calls as the project's drawer, with that project's ID.
  const trialFor = useMemo<CollectionSettingsProps["trialFor"]>(
    () => (projectId) => ({
      ...localTrialRun(projectId),
      loadProjectContext: async () => (await import("../context/project-context-store")).loadProjectContext(await getDataStore(), projectId),
    }),
    [],
  );

  if (error) return <LoadError message={error} />;
  if (!state) return <Spinner />;

  const { availableProjects, orgBaseUrl } = state;
  return (
    <CollectionSettings
      initialTab={state.initialTab}
      connectionStore={connectionStore}
      loadAiSetup={loadAiSetup}
      environment={pageEnvironment()}
      loadEnvironment={loadEnvironment}
      savedScope={state.scope}
      scopeChosen={state.scopeChosen}
      onSaveScope={async (scope) => saveSettings(await getDataStore(), currentProjectId(), scopeToSettings(scope))}
      savedLanguage={state.language}
      onSaveLanguage={async (language) => saveSettings(await getDataStore(), "", { language })}
      availableProjects={availableProjects}
      loadOverview={async () => loadOverview(await extensionDataManager(), availableProjects, isDocumentMissing)}
      // The project's Boardmate settings (the dev and prod packages have different extension IDs).
      projectLink={(name) => manageTemplatesUrl(orgBaseUrl, name, SDK.getExtensionContext().id)}
      orgTemplates={state.orgTemplates}
      templateOps={templateOps}
      trialFor={trialFor}
    />
  );
}

void initSdk().then(() => {
  const root = document.getElementById("root");
  if (root) render(<App />, root);
});
