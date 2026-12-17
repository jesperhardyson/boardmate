import "../ui/styles.css";
import { createRoot } from "react-dom/client";
import { StrictMode, useEffect, useState } from "react";
import type { TypePair } from "@boardmate/shared";
import { initSdk } from "../sdk-init";
import { applyLanguage } from "../i18n/language";
import { adoOrgBaseUrl, currentProjectId, getDataStore, getFormService, getProjectSettingsUrl, workItemUrl } from "../host";
import { isEffectivelyEnabled, loadSettings } from "../settings/activation-store";
import { isProjectOffError } from "../api/project-off";
import { loadChildTypePairs } from "../api/child-type-pairs";
import { lazyPanel } from "../settings/lazy-panel";
import type { LocalBreakdownGateProps } from "../breakdown-local/host";
import { ChildGenerator, type ChildGeneratorProps } from "./ChildGenerator";
import { offChildgenCalls } from "./connect";
import { formEvents } from "../workitem/form-events";
import { Spinner } from "../ui/Spinner";
import { RetryError } from "../ui/retry-error";
import { t } from "../i18n/en-childgen";

/** The generator waits for this user's AI connection (a lazy chunk). */
const LocalBreakdownGate = lazyPanel<LocalBreakdownGateProps>(() => import("../breakdown-local/host").then((m) => m.LocalBreakdownGate));

interface AppState {
  /** The ADO root URL; if missing (for example Server without a known base URL), #id becomes text. */
  orgUrl?: string;
  projectId: string;
  parentId: number;
  parentType: string;
  typePairs: TypePair[];
  typeCategories?: Record<string, string>;
  /** Boardmate is off for the project (the settings, or the type-pair read answered not enabled). */
  projectOff?: boolean;
}

function App({ orgUrl, projectId, parentId, parentType, typePairs, typeCategories, projectOff }: AppState) {
  const generator = (calls: Pick<ChildGeneratorProps, "generate" | "create">) => (
    <ChildGenerator
      workItemUrl={orgUrl ? (id) => workItemUrl(orgUrl, projectId, id) : undefined}
      projectId={projectId}
      parentId={parentId}
      parentType={parentType}
      typePairs={typePairs}
      typeCategories={typeCategories}
      projectOff={projectOff}
      settingsUrl={getProjectSettingsUrl(orgUrl) || undefined}
      {...calls}
    />
  );
  // Off for the project: the generator's notice, with no connection asked for.
  if (!projectOff) {
    return (
      <LocalBreakdownGate projectId={projectId} parentId={parentId} parentType={parentType}>
        {generator}
      </LocalBreakdownGate>
    );
  }
  return generator(offChildgenCalls);
}

// The project's type pairs don't depend on which work item is shown —
// fetched once per iframe, even when ADO reuses it for the next work item.
interface Static {
  orgUrl?: string;
  typePairs: TypePair[];
  typeCategories?: Record<string, string>;
  projectOff?: boolean;
}
let staticData: Promise<Static> | undefined;
function childgenStatic(projectId: string): Promise<Static> {
  if (!staticData) {
    staticData = (async () => {
      // Links to created work items are a convenience: if the address can't be determined, #id becomes text.
      const orgUrlPromise = Promise.resolve().then(adoOrgBaseUrl).catch(() => undefined);
      // On/off for the project. A read error fails the load (an error with Try again, nothing sent — rule 18), never
      // "on". Off: the type pairs aren't fetched.
      const settings = await getDataStore().then((ds) => loadSettings(ds, projectId));
      // The organization's language before anything with text renders (no English flash).
      await applyLanguage(settings.language ?? "en", () => import("../i18n/sv/childgen"));
      const on = isEffectivelyEnabled(settings, projectId);
      if (!on) return { orgUrl: await orgUrlPromise, typePairs: [], projectOff: true };
      try {
        const { enabled, typeCategories } = await loadChildTypePairs(projectId);
        return { orgUrl: await orgUrlPromise, typePairs: enabled, typeCategories };
      } catch (e) {
        // The read says off: the notice instead of an error.
        if (isProjectOffError(e)) return { orgUrl: await orgUrlPromise, typePairs: [], projectOff: true };
        throw e;
      }
    })();
    staticData.catch(() => {
      staticData = undefined;
    });
  }
  return staticData;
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
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const [retry, setRetry] = useState(0);
  // The revision the shown work item was read for (see form-events.ts): a late read for an earlier work item
  // (A → B → A) is never taken as current.
  const [loadedRevision, setLoadedRevision] = useState(-1);
  // Follows ADO's work item switch in the reused iframe (see form-events.ts).
  const { revision, stale } = formEvents.useFormSession(state?.parentId ?? (unsaved ? 0 : null), loadedRevision);
  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        await initSdk();
        formEvents.ensureRegistered();
        const projectId = currentProjectId();
        // Start the type-pair fetch right away, in parallel with reading the form.
        const staticPromise = childgenStatic(projectId);
        const form = await formService();
        const [parentId, parentType] = await Promise.all([
          form.getId(),
          form.getFieldValue("System.WorkItemType"),
        ]);
        if (!current) return;
        // An unsaved, newly created work item has id 0 — there's nothing
        // to generate child items FOR until it's saved.
        if (!parentId) {
          setError(null);
          setUnsaved(true);
          setLoadedRevision(revision);
          return;
        }
        const stat = await staticPromise;
        if (!current) return;
        setUnsaved(false);
        setError(null);
        setState({
          orgUrl: stat.orgUrl,
          projectId,
          parentId,
          parentType: String(parentType ?? ""),
          typePairs: stat.typePairs,
          typeCategories: stat.typeCategories,
          projectOff: stat.projectOff,
        });
        setLoadedRevision(revision);
      } catch (e) {
        if (current) setError(e instanceof Error ? e.message : t("error.generic"));
      }
    })();
    return () => {
      current = false;
    };
  }, [revision, retry]);
  if (error) {
    return (
      <RetryError
        message={error}
        onRetry={() => {
          setError(null);
          setRetry((r) => r + 1);
        }}
      />
    );
  }
  if (unsaved) return <p className="dt-note">{t("childgen.unsavedItem")}</p>;
  if (!state || stale) return <Spinner />;
  // key: a new work item must not inherit the previous work item's suggestions.
  return <App key={state.parentId} {...state} />;
}

// Start the SDK handshake right at module load and render the spinner
// at the same time — don't wait for the handshake before something shows.
void initSdk();
const root = document.getElementById("root");
if (root) createRoot(root).render(<StrictMode><Loader /></StrictMode>);
