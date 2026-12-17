import "../ui/styles.css";
import * as SDK from "azure-devops-extension-sdk";
import { render } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { initSdk } from "../sdk-init";
import { applyLanguage } from "../i18n/language";
import {
  adoOrgBaseUrlAtMount,
  currentProjectId,
  currentProjectName,
  getDataStore,
  getFormService,
  fieldWriter,
  readFieldValue,
  manageTemplatesUrl,
  openFieldResultDialog,
} from "../host";
import { getTemplateStore } from "../host-templates";
import { isEffectivelyEnabled, loadFieldRoles, loadSettings } from "../settings/settings-store";
import { loadChildTypePairs } from "../api/child-type-pairs";
import { FieldActions, loadFocusView, type FieldActionTemplate, type FieldRun, type RunGate } from "./field-actions";
import { lazyPanel } from "../settings/lazy-panel";
import type { LocalRunGateProps, RunComplete } from "../fields-local/LocalRunGate";

/** The gate in front of each run: it waits for this user's AI connection (a lazy chunk). */
const LocalRunGate = lazyPanel<LocalRunGateProps>(() => import("../fields-local/LocalRunGate").then((m) => m.LocalRunGate));
import type { FieldWriter } from "./apply";
import {
  categoryOf,
  loadPanelStatic,
  loadTypeInfo,
  reviewTemplatesFor,
  templatesForFields,
  withRunnableStandards,
  type PanelStatic,
  type TypeInfo,
} from "./panel-data";
import { formEvents } from "./form-events";
import { loadHiddenOrgTemplateIds } from "../prompts/hidden-org-templates-store";
import { inPageLanguage } from "../prompts/standard-templates";
import { loadProjectContext } from "../context/project-context-store";
import { Spinner } from "../ui/Spinner";
import { useAutoResize } from "../ui/use-auto-resize";
import { t } from "../i18n/en-panel";
import type { InsightsSettings } from "@boardmate/shared/src/insights";
import { loadInsightsSettings } from "../settings/settings-store";
import { openInsightsPanel } from "../host";
import { useInsightsMenu } from "./use-insights-menu";
import { refreshForm } from "./insights-menu";
import { openTestStepsDialog } from "../host-panel";
import { openStepsUnlessDirty, stepsRowMode } from "./test-steps-row";

/** The run outside the gate, which never starts: an error instead of a call. */
const noConnection: RunComplete = async function* () {
  yield { type: "error", message: t("error.generic") };
};

interface PanelState {
  hasProjectContext: boolean;
  manageUrl?: string;
  /** ADO's root URL ("Based on" links); undefined = not determined → no wiki links. */
  orgUrl?: string;
  templates: FieldActionTemplate[];
  /** The work item's type, for the engine's type filter; undefined = unknown. */
  type?: string;
  writer: FieldWriter;
  workItemId: number;
  form: Awaited<ReturnType<typeof getFormService>>;
  /** The form's field types per reference name (lowercase), for reading values as text. */
  fieldTypes: Map<string, number | undefined>;
  /** The project's Insights settings; undefined = no Insights row. */
  insights?: InsightsSettings;
  /** Custom review templates for the type — run under Custom checks in the Insights dialog. */
  reviews: { id: string; title: string }[];
  /** Boardmate is off for the project: the notice and greyed-out AI buttons. */
  projectOff: boolean;
  /** A Test Case (the type has Steps): the Steps row's mode; null = no row. */
  stepsMode: "write" | "improve" | null;
}

/** What the loader read: the panel, or a work item from another project (nothing runs for it). */
type Loaded = (PanelState & { otherProject?: false }) | { otherProject: true; workItemId: number };

function App({ hasProjectContext, manageUrl, orgUrl, templates, reviews, type, writer, workItemId, form, fieldTypes, insights, revision, projectOff, stepsMode }: PanelState & { revision: number }) {
  const projectId = currentProjectId();
  useAutoResize();
  // Insights: the row in the More actions menu and "Write suggestion" (runs the field's template for the role).
  const [startRequest, setStartRequest] = useState<{ templateId: string; key: number } | undefined>(undefined);
  const insightsMenu = useInsightsMenu({
    projectId,
    workItemId,
    revision,
    type,
    settings: insights,
    deps: {
      // Lazy: read in the browser when the row is filled (not in the form's startup script). Off for the project: no
      // checks (the row is greyed out).
      fetchRules: async (p, id) => (projectOff ? null : (await import("../insights-local/host")).insightsRules(p, id)),
      // The side panel. The title is read from the form
      // when the panel opens (an unsaved title shows too); error → no title.
      openDialog: (config, onClose) =>
        void (async () => {
          const title = await readFieldValue(form, "System.Title").catch(() => "");
          await openInsightsPanel(
            {
              ...config,
              // The Boardmate sidebar on its Insights tab (the same panel as the Boardmate menu item opens).
              tab: "insights",
              ...(type ? { type } : {}),
              title,
              // Custom review templates for the type run in the panel; the field's templates may be suggested.
              reviews: reviews.map((r) => ({ id: r.id, title: r.title })),
              runnable: templates.map((x) => ({ id: x.id, title: x.title })),
              // The chat wrote to the work item: reload the form unless it has unsaved changes.
              onItemChanged: () => refreshForm(form, workItemId),
            },
            onClose,
          );
        })().catch(() => {}),
    },
    onTemplate: (req) => {
      const template = "templateId" in req ? templates.find((x) => x.id === req.templateId) : templates.find((x) => x.feature === req.role);
      if (template) setStartRequest({ templateId: template.id, key: Date.now() });
    },
  });
  // The run (the template engine) is in the focus view's lazy chunk, loaded right after the panel mounts.
  const makeRun =
    (runComplete: RunComplete): FieldRun =>
    async function* (refName, signal, templateId) {
      const { runTemplate } = await loadFocusView();
      yield* runTemplate({
        templates,
        refName,
        templateId,
        signal,
        projectId,
        workItemId,
        type,
        readField: (ref) => readFieldValue(form, ref),
        fieldTypes,
        runComplete,
      });
    };
  // The gate keeps one identity for the panel's life. A new component on each render would remount the
  // run, aborting the suggestion and sending the work item again (the Insights rules or a save re-render App mid-run).
  const makeRunRef = useRef(makeRun);
  makeRunRef.current = makeRun;
  const runGate = useMemo<RunGate>(() => {
    return function Gate(p) {
      return <LocalRunGate {...p} makeRun={(rc) => makeRunRef.current(rc)} />;
    };
  }, []);
  return (
    <FieldActions
      templates={templates}
      writer={writer}
      hasProjectContext={hasProjectContext}
      manageUrl={manageUrl}
      orgUrl={orgUrl}
      // The Original tab shows the field's value in the form (including unsaved changes).
      readCurrent={(refName) => readFieldValue(form, refName)}
      insights={insightsMenu}
      projectOff={projectOff}
      // The Steps row (a Test Case): the dialog writes the saved work item, so a dirty form gets a note instead.
      // After a write the form is reloaded (unless it has unsaved changes by then).
      testSteps={
        stepsMode
          ? {
              mode: stepsMode,
              onOpen: () =>
                openStepsUnlessDirty(form, () =>
                  openTestStepsDialog({ projectId, workItemId, fromForm: true }, (result) => {
                    if (result === "written") void refreshForm(form, workItemId);
                  }),
                ),
            }
          : undefined
      }
      startRequest={startRequest}
      // Long single-field results open in the wide result dialog, with the work item's number and (unsaved) title.
      openResultDialog={(data, onClose) =>
        void (async () => {
          const title = await readFieldValue(form, "System.Title").catch(() => "");
          await openFieldResultDialog(data.title, { ...data, workItemId, workItemTitle: title }, onClose);
        })().catch(() => {})
      }
      // Never started on its own: every run goes through runGate, which gives the run with this user's connection.
      run={makeRun(noConnection)}
      // Each run waits for this user's AI connection, and the suggestion comes from the browser.
      runGate={runGate}
    />
  );
}

// Settings and templates don't depend on which work item is shown — fetched
// once per iframe even when ADO reuses it for the next work item.
type Static = PanelStatic & { manageUrl?: string; orgUrl?: string; insights?: InsightsSettings; on: boolean };
let staticData: Promise<Static> | undefined;
function panelStatic(): Promise<Static> {
  if (!staticData) {
    const projectId = currentProjectId();
    staticData = (async () => {
      const [ds, templateStore] = await Promise.all([getDataStore(), getTemplateStore()]);
      // On/off for the project, in parallel with the templates. A read error fails the panel's load (an error with
      // a retry, nothing sent — rule 18), never "on".
      // The organization's language is set before the panel renders any text (no English flash).
      const activation = loadSettings(ds, projectId).then(async (s) => {
        await applyLanguage(s.language ?? "en", () => import("../i18n/sv/workitem"));
        return isEffectivelyEnabled(s, projectId);
      });
      activation.catch(() => {}); // awaited below; handled here so an earlier error doesn't leave it unobserved
      const loaded = await loadPanelStatic({
        listOrgTemplates: () => templateStore.listOrgTemplates(),
        listProjectTemplates: () => templateStore.listProjectTemplates(projectId),
        loadHiddenOrgTemplateIds: () => loadHiddenOrgTemplateIds(ds, projectId),
        // Once per iframe, like the hub (the context rarely changes).
        loadProjectContext: () => loadProjectContext(ds, projectId),
        loadFieldRoles: () => loadFieldRoles(ds, projectId),
      });
      // The link to template management is only a convenience: if the address can't
      // be determined (for example ADO Server without a known base URL), the option is hidden.
      let manageUrl: string | undefined;
      let orgUrl: string | undefined;
      try {
        // Kept with the static data for the iframe, so a first failure gets one more try after the back-off.
        orgUrl = await adoOrgBaseUrlAtMount();
        manageUrl = manageTemplatesUrl(orgUrl, currentProjectName(), SDK.getExtensionContext().id);
      } catch {
        manageUrl = undefined;
      }
      // The Insights settings (the project's on/off, checks and types); error → no Insights row.
      const insights = await loadInsightsSettings(ds, projectId).catch(() => undefined);
      const on = await activation;
      // The standard templates' names in the page's language: only now is it known (the templates may load first).
      return { ...loaded, templates: loaded.templates.map(inPageLanguage), manageUrl, orgUrl, insights, on };
    })();
    staticData.catch(() => {
      staticData = undefined; // the next work item gets to try again
    });
  }
  return staticData;
}

// The types' categories and the engine's standard catalog (the same cached response as the generator's type pairs).
// The panel waits at most TYPE_INFO_TIMEOUT_MS; an error or a timeout isn't saved, so the next
// work item in the iframe tries again.
const TYPE_INFO_TIMEOUT_MS = 1500;
let typeInfoData: Promise<TypeInfo | null> | undefined;
function typeInfo(): Promise<TypeInfo | null> {
  if (!typeInfoData) {
    const projectId = currentProjectId();
    const loading = loadTypeInfo(() => loadChildTypePairs(projectId), TYPE_INFO_TIMEOUT_MS);
    typeInfoData = loading;
    void loading.then((info) => {
      if (!info && typeInfoData === loading) typeInfoData = undefined;
    });
  }
  return typeInfoData;
}

// The form service always follows the active work item — one per iframe is enough.
let formServicePromise: ReturnType<typeof getFormService> | undefined;
function formService(): ReturnType<typeof getFormService> {
  if (!formServicePromise) {
    formServicePromise = getFormService();
    formServicePromise.catch(() => {
      formServicePromise = undefined;
    });
  }
  return formServicePromise;
}

function Loader() {
  const [state, setState] = useState<Loaded | null>(null);
  // The revision the shown work item was read for (see form-events.ts).
  const [loadedRevision, setLoadedRevision] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  // Follows ADO's work item switch in the reused iframe (see form-events.ts).
  const { revision, stale } = formEvents.useFormSession(state?.workItemId ?? null, loadedRevision);
  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        await initSdk();
        formEvents.ensureRegistered();
        // The work item-specific data (id, fields) is re-read on every onLoaded; the
        // static data is shared. Everything starts in parallel.
        const [stat, form, info] = await Promise.all([panelStatic(), formService(), typeInfo()]);
        const [id, fields, type, teamProject] = await Promise.all([
          form.getId(),
          form.getFields(),
          // The type controls the standard templates' targets via the field mapping; error → no roles (as before).
          (form.getFieldValue("System.WorkItemType") as Promise<unknown>).catch(() => undefined),
          // The work item's project: the settings, templates and calls are the page's project's.
          form.getFieldValue("System.TeamProject") as Promise<unknown>,
        ]);
        if (!current) return;
        // A work item from another project (for example in a cross-project query): the page's project's on/off,
        // templates and context don't apply to it, so nothing runs.
        if (typeof teamProject !== "string" || teamProject.toLowerCase() !== currentProjectName().toLowerCase()) {
          setError(null);
          setState({ otherProject: true, workItemId: id });
          setLoadedRevision(revision);
          return;
        }
        const typeName = typeof type === "string" && type ? type : undefined;
        const refs = fields.map((f) => f.referenceName);
        // A Test Case: whether it has steps decides the row's label; a read error → Write.
        const steps = stepsRowMode(refs, "") ? await (form.getFieldValue("Microsoft.VSTS.TCM.Steps") as Promise<unknown>).catch(() => "") : "";
        if (!current) return;
        setError(null);
        setState({
          hasProjectContext: stat.hasProjectContext,
          manageUrl: stat.manageUrl,
          orgUrl: stat.orgUrl,
          templates: templatesForFields(
            withRunnableStandards(stat.templates, info),
            fields,
            typeName
              ? { type: typeName, mapping: stat.fieldRoles, category: categoryOf(info?.typeCategories ?? null, typeName) }
              : undefined,
          ),
          type: typeName,
          insights: stat.insights,
          projectOff: !stat.on,
          stepsMode: stepsRowMode(refs, steps),
          // Without a known type, only reviews that apply to all types.
          reviews: reviewTemplatesFor(stat.templates, typeName)
            .filter((r) => typeName !== undefined || !r.types?.length)
            .map((r) => ({ id: r.id, title: r.title })),
          writer: fieldWriter(form),
          workItemId: id,
          form,
          fieldTypes: new Map(fields.map((f) => [f.referenceName.toLowerCase(), f.type as number | undefined])),
        });
        setLoadedRevision(revision);
      } catch (e) {
        // Without this catch the panel gets stuck on the spinner forever if
        // any of the calls above throws (for example the project's settings can't be read,
        // a network error, or an ADO SDK error). Nothing runs; Try again reads everything again.
        if (current) setError(e instanceof Error ? e.message : t("error.generic"));
      }
    })();
    return () => {
      current = false;
    };
  }, [revision, retry]);
  if (error)
    return (
      <div className="chat-error" role="alert">
        <p>{error}</p>
        <button
          type="button"
          className="btn-link"
          onClick={() => {
            setError(null);
            setRetry((r) => r + 1);
          }}
        >
          {t("panel.retry")}
        </button>
      </div>
    );
  if (!state || stale) return <Spinner />;
  if (state.otherProject) return <p className="field-hint">{t("panel.otherProject")}</p>;
  // key: a new work item in the same iframe must not inherit the previous work item's preview.
  return <App key={state.workItemId} {...state} revision={revision} />;
}

// Start the SDK handshake right at module load and render the spinner
// at the same time — don't wait for the handshake before something shows.
void initSdk();
const root = document.getElementById("root");
if (root) render(<Loader />, root);
