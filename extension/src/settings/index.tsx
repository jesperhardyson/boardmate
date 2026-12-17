import { render } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { DocCapabilities, DocSourcesStatus, TypePair } from "@boardmate/shared";
import type { CodeSettings } from "@boardmate/shared/src/code-settings";
import { loadCodeSettings, saveCodeSettings } from "./code-settings-store";
import type { InsightsSettings } from "@boardmate/shared/src/insights";
import type { FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import * as SDK from "azure-devops-extension-sdk";
import type { IHostNavigationService } from "azure-devops-extension-api/Common/CommonServices";
import { initSdk } from "../sdk-init";
import { applyLanguage } from "../i18n/language";
import { adoOrgBaseUrlAtMount, currentProjectId, currentProjectName, getDataStore, getHostQueryParam, getProjectContextUrl } from "../host";
import { getTemplateStore } from "../host-template-store";
import { ProjectSettings } from "./project-settings";
import { Spinner } from "../ui/Spinner";
import { LoadError, errorText } from "../ui/load-error";
import {
  loadSettings,
  saveSettings,
  loadDocCapabilities,
  saveDocCapabilities,
  loadFieldRoles,
  saveFieldRoles,
  loadInsightsSettings,
  saveInsightsSettings,
} from "./settings-store";
import { loadHiddenOrgTemplateIds, saveHiddenTemplateIds } from "../prompts/hidden-org-templates-store";
import type { StoredPromptTemplate } from "../prompts/template-store";
import type { TemplateOps } from "../prompts/TemplatesPanel";
import { loadChildTypePairs } from "../api/child-type-pairs";
import { loadGeneratorSettings, saveGeneratorSettings } from "../childgen/type-pairs-store";
import type { GeneratorSettings, Persisters, SettingsState } from "./drafts";
import type { ProjectSettingsProps } from "./project-settings";
import "../ui/styles.css";
import { localTrialRun } from "../fields-local/lazy-trial-run";

// The project settings loader: reads the saved state of all sections and gives the shell the write paths.
// Everything only the panels' content needs (fields, wiki pages, repos, trial run) loads lazily on first use.

interface Loaded {
  initialTab?: string;
  managedByOrg: boolean;
  saved: SettingsState;
  ownTemplates: StoredPromptTemplate[];
  orgTemplates: StoredPromptTemplate[];
  typeCategories?: Record<string, string>;
  discoveredTypePairs: TypePair[];
  /** The discovery failed (discoveredTypePairs is then empty, not "no pairs"). */
  discoveryFailed: boolean;
  backlog?: unknown;
  docSourcesStatus: DocSourcesStatus | null;
  projectContextUrl?: string;
}

/**
 * The open section → the host page's `?tab=` (an empty value removes it), so a reload or a copied link opens the same
 * section. The same host service as getHostQueryParam; best effort: a failure only leaves the URL as it was.
 */
function setHostTab(tab: string): void {
  SDK.getService<IHostNavigationService>("ms.vss-features.host-navigation-service")
    .then((nav) => nav.setQueryParams({ tab }))
    .catch(() => {});
}

/** A section that can't be read becomes null: it shows the error and is never saved (a Save would overwrite). */
const orNull = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);


/** The project's type pairs and the doc sources' status, read in the browser: at load and again on activation. */
async function loadBackendState(
  projectId: string,
): Promise<Pick<Loaded, "typeCategories" | "discoveredTypePairs" | "discoveryFailed" | "backlog" | "docSourcesStatus">> {
  const [typePairs, docSourcesStatus] = await Promise.all([
    loadChildTypePairs(projectId).catch(() => null),
    import("../docs-local/host").then((m) => m.docSourcesStatus(projectId)).catch(() => null),
  ]);
  if (!typePairs) return { discoveredTypePairs: [], discoveryFailed: true, docSourcesStatus };
  return {
    // The standard templates' types: the same response as the generator's type pairs.
    ...(typePairs.typeCategories ? { typeCategories: typePairs.typeCategories } : {}),
    discoveredTypePairs: typePairs.discovered,
    discoveryFailed: false,
    ...("backlog" in typePairs ? { backlog: typePairs.backlog } : {}),
    docSourcesStatus,
  };
}

async function loadTemplates(projectId: string): Promise<{ ownTemplates: StoredPromptTemplate[]; orgTemplates: StoredPromptTemplate[] }> {
  const store = await getTemplateStore();
  const [ownTemplates, orgTemplates] = await Promise.all([store.listProjectTemplates(projectId), store.listOrgTemplates()]);
  return { ownTemplates, orgTemplates };
}

function App() {
  const [state, setState] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const projectId = currentProjectId();

  useEffect(() => {
    void (async () => {
      try {
        const ds = await getDataStore();
        const backendState = loadBackendState(projectId);
        const [s, templates, hidden, backend, generator, caps, insights, code, roles, initialTab, orgUrl] = await Promise.all([
          loadSettings(ds, projectId),
          loadTemplates(projectId),
          loadHiddenOrgTemplateIds(ds, projectId),
          backendState,
          // No saved pairs and a failed discovery: unreadable (a Save would write an empty list = Break down off).
          orNull<GeneratorSettings>(loadGeneratorSettings(ds, projectId, backendState.then((b) => (b.discoveryFailed ? null : b.discoveredTypePairs)))),
          loadDocCapabilities(ds, projectId),
          orNull<InsightsSettings>(loadInsightsSettings(ds, projectId)),
          orNull<CodeSettings>(loadCodeSettings(ds, projectId)),
          orNull<FieldRoleMapping>(loadFieldRoles(ds, projectId)),
          getHostQueryParam("tab"),
          adoOrgBaseUrlAtMount(),
        ]);
        // The organization's language before anything with text renders (no English flash).
        await applyLanguage(s.language ?? "en", () => import("../i18n/sv/settings"));
        const contextUrl = getProjectContextUrl(orgUrl);
        setState({
          initialTab,
          managedByOrg: s.activateEverywhere || (s.enabledProjects?.includes(projectId) ?? false),
          saved: { enabled: s.projectEnabled, insights, generator, caps, code, roles, hidden },
          ...templates,
          ...backend,
          ...(contextUrl ? { projectContextUrl: contextUrl } : {}),
        });
      } catch (e) {
        // Without the catch the spinner spins forever (for example, settings that can't be read).
        setError(errorText(e));
      }
    })();
  }, [projectId]);

  // Each section is written to its own document (the same one the engine reads).
  const persist = useMemo<Persisters>(
    () => ({
      enabled: async (enabled) => saveSettings(await getDataStore(), projectId, { projectEnabled: enabled }),
      insights: async (v) => saveInsightsSettings(await getDataStore(), projectId, v),
      generator: async (v) => saveGeneratorSettings(await getDataStore(), projectId, v),
      caps: async (v: DocCapabilities) => saveDocCapabilities(await getDataStore(), projectId, v),
      // saveChanged passes the code section already normalized (codeToSave: diff only with pull requests).
      code: async (v) => saveCodeSettings(await getDataStore(), projectId, v),
      roles: async (v) => saveFieldRoles(await getDataStore(), projectId, v),
      hidden: async (v) => saveHiddenTemplateIds(await getDataStore(), projectId, v),
    }),
    [projectId],
  );

  // The field roles table: once per page (the types for Insights, Fields and roles and the type dots).
  // A failed read (null) isn't kept: it's read again when the project is turned on.
  const loadFieldRoleRows = useMemo(() => {
    let once: ReturnType<ProjectSettingsProps["loadFieldRoleRows"]> | undefined;
    return () =>
      (once ??= import("../fields-local/local-settings-host")
        .then((m) => m.loadFieldRoleRows(projectId))
        .then((r) => {
          if (r === null) once = undefined;
          return r;
        }));
  }, [projectId]);

  async function reloadBackendState(): Promise<void> {
    const backend = await loadBackendState(projectId);
    setState((prev) => (prev ? { ...prev, ...backend } : prev));
  }

  const sources = useMemo<ProjectSettingsProps["sources"]>(
    () => ({
      // Read in the browser with the user's token (a lazy chunk).
      loadRepos: async () => (await import("../docs-local/host")).codeRepos(projectId),
      loadFound: async () => (await import("../docs-local/host")).docSourcesFound(projectId),
    }),
    [projectId],
  );

  async function reloadTemplates(): Promise<void> {
    const templates = await loadTemplates(projectId);
    setState((prev) => (prev ? { ...prev, ...templates } : prev));
  }

  // Stable reference: the editor and the trial run's search don't refetch on every rerender.
  const contextUrl = state?.projectContextUrl;
  const templates = useMemo<TemplateOps>(() => {
    // The editor's header names the project ("Project template · {project}").
    const projectName = currentProjectName();
    return {
      ...(contextUrl ? { projectContextUrl: contextUrl } : {}),
      ...(projectName ? { projectName } : {}),
      onCreate: async (t) => {
        await (await getTemplateStore()).saveProjectTemplate(projectId, t);
        await reloadTemplates();
      },
      onUpdate: async (t) => {
        await (await getTemplateStore()).saveProjectTemplate(projectId, t);
        await reloadTemplates();
      },
      onDelete: async (id) => {
        await (await getTemplateStore()).deleteProjectTemplate(projectId, id);
        await reloadTemplates();
      },
      loadFields: async () => (await import("../fields-local/local-settings-host")).loadEditorFields(projectId),
      loadWikiPages: async () => (await import("../docs-local/host")).wikiPages(projectId),
      loadProjectContext: async () => (await import("../context/project-context-store")).loadProjectContext(await getDataStore(), projectId),
      // Trial run: the template goes inline against a work item in the project, in the browser; nothing is saved.
      ...localTrialRun(projectId),
    };
  }, [projectId, contextUrl]);

  if (error) return <LoadError message={error} />;
  if (!state) return <Spinner />;

  return (
    <ProjectSettings
      initialTab={state.initialTab}
      onTabChange={setHostTab}
      managedByOrg={state.managedByOrg}
      saved={state.saved}
      persist={persist}
      discoveredTypePairs={state.discoveredTypePairs}
      backlog={state.backlog}
      docSourcesStatus={state.docSourcesStatus}
      ownTemplates={state.ownTemplates}
      orgTemplates={state.orgTemplates}
      typeCategories={state.typeCategories}
      loadFieldRoleRows={loadFieldRoleRows}
      onActivated={() => void reloadBackendState()}
      sources={sources}
      templates={templates}
    />
  );
}

void initSdk().then(() => {
  const root = document.getElementById("root");
  if (root) render(<App />, root);
});
