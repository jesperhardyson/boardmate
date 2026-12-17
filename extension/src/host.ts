import * as SDK from "azure-devops-extension-sdk";
import type { IExtensionDataService, IHostNavigationService, IHostPageLayoutService, ILocationService } from "azure-devops-extension-api/Common/CommonServices";
import type { IWorkItemFormService } from "azure-devops-extension-api/WorkItemTracking";
import type { PathRef } from "@boardmate/shared";
import type { DataStore } from "./settings/settings-store";
import type { FieldWriter } from "./workitem/apply";
import { formValueText } from "./workitem/form-value";
import { questionsTitle, settingsConflict, settingsReadFailed, settingsWriteFailed, writeRefused } from "./i18n/en-host";
import { fieldTitle } from "./i18n/en-field-names";
import { fill } from "./i18n/en";
import { openSidebar, PANEL_SIZE_LARGE } from "./host-panel";
import { pageIsHosted } from "./page-hosted";
import { adoUrlsFor, adoUrlsForCollection, isServicesHost, type AdoUrls } from "@boardmate/shared/src/ai/engine/auth/ado-urls";

// Stable contribution IDs (the package's enums are AMD modules that don't bundle cleanly;
// the values are stable). Verified live against ADO Services.
const EXTENSION_DATA_SERVICE_ID = "ms.vss-features.extension-data-service";
const WORK_ITEM_FORM_SERVICE_ID = "ms.vss-work-web.work-item-form";
const LOCATION_SERVICE_ID = "ms.vss-features.location-service";
const HOST_NAVIGATION_SERVICE_ID = "ms.vss-features.host-navigation-service";
const HOST_PAGE_LAYOUT_SERVICE_ID = "ms.vss-features.host-page-layout-service";

// Explicit collection that both the SDK's data service and the engine's REST
// reads use, so a REST read finds what the settings wrote. (getValue/setValue use an
// opaque default collection that REST doesn't reach.)
const SETTINGS_COLLECTION = "settings";

/**
 * Isolates all ADO host-specific calls in one place. Server vs. Services
 * differences (token, Extension Data, origin) are handled here and verified live.
 */

export function getToken(): Promise<string> {
  return SDK.getAccessToken();
}

export function currentProjectId(): string {
  return SDK.getWebContext().project?.id ?? "";
}

/**
 * The collection's/organization's root URL, without a trailing slash. Comes from
 * the SDK's location service (`getServiceLocation()` without arguments = the root URL for
 * the page's host — the same one azure-devops-extension-api's getClient uses), so
 * it's right on ADO Server (for example `https://ado.contoso.local/tfs/DefaultCollection`).
 * Only http(s) is accepted, and on Services only https on a Microsoft host (dev.azure.com, *.visualstudio.com). On Server the cleaned URL must also pass
 * adoUrlsForCollection (the same check resolveAdoUrls makes), so a Services host, a trailing-dot host and the like
 * are refused on every path that sends the token, not only the ones that go through resolveAdoUrls. If that fails:
 * - Services: `https://dev.azure.com/{org}` (that address is always right there);
 * - Server: undefined — NEVER dev.azure.com (the user's token to the wrong host).
 *   Cards then read/write nothing and links become text.
 * Query, fragment and credentials are removed.
 */
export async function resolveAdoBaseUrl(deps: {
  getLocation: () => Promise<string>;
  isHosted: boolean;
  hostName: string;
}): Promise<string | undefined> {
  try {
    const url = new URL(await deps.getLocation());
    if (url.protocol === "https:" || (!deps.isHosted && url.protocol === "http:")) {
      const base = `${url.origin}${url.pathname}`.replace(/\/+$/, "");
      if (deps.isHosted && !isServicesHost(url.hostname)) throw new Error("not a Services host");
      if (!deps.isHosted) adoUrlsForCollection(base, { allowHttp: true }); // throws on an invalid collection URL
      return base;
    }
  } catch {
    // falls through
  }
  return deps.isHosted ? `https://dev.azure.com/${encodeURIComponent(deps.hostName)}` : undefined;
}

let baseUrlPromise: Promise<string | undefined> | undefined;

/** How long a failed lookup is remembered, so rapid callers don't hammer the SDK; after it a new lookup runs. */
export const FAILED_LOOKUP_BACKOFF_MS = 2000;

/** How long the location service gets to answer; a lookup that hangs then counts as failed (and the back-off applies). */
export const LOCATION_LOOKUP_TIMEOUT_MS = 10_000;

/** `promise`, or a rejection after `ms` if it hasn't settled by then. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("lookup timed out")), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * Keeps a lookup for the iframe once it has a value; an empty result or a rejection is kept for
 * FAILED_LOOKUP_BACKOFF_MS and then dropped, so a later call tries again. (Exported for tests.)
 */
export function keepIfFound<T>(promise: Promise<T>, isEmpty: (value: T) => boolean, clear: (stale: Promise<T>) => void): Promise<T> {
  const dropLater = () => setTimeout(() => clear(promise), FAILED_LOOKUP_BACKOFF_MS);
  // The rejection handler also keeps this side chain from being an unhandled rejection; callers still see it.
  void promise.then((value) => {
    if (isEmpty(value)) dropLater();
  }, dropLater);
  return promise;
}

/**
 * The ADO root URL for the iframe (see resolveAdoBaseUrl), kept once found; a failed lookup is tried again after
 * the back-off.
 */
export function adoOrgBaseUrl(): Promise<string | undefined> {
  if (baseUrlPromise) return baseUrlPromise;
  const host = SDK.getHost();
  const lookup = resolveAdoBaseUrl({
    getLocation: () =>
      withTimeout(
        SDK.getService<ILocationService>(LOCATION_SERVICE_ID).then((svc) => svc.getServiceLocation()),
        LOCATION_LOOKUP_TIMEOUT_MS,
      ),
    isHosted: pageIsHosted(),
    hostName: host.name,
  });
  baseUrlPromise = keepIfFound(lookup, (v) => v === undefined, (stale) => {
    if (baseUrlPromise === stale) baseUrlPromise = undefined;
  });
  return baseUrlPromise;
}

/**
 * For entries that read the address once when they mount: adoOrgBaseUrl, and if that finds nothing, one more try
 * after the back-off, so a passing failure doesn't stay for the iframe's life. Never rejects.
 */
export async function adoOrgBaseUrlAtMount(): Promise<string | undefined> {
  const first = await adoOrgBaseUrl().catch(() => undefined);
  if (first !== undefined) return first;
  await new Promise((resolve) => setTimeout(resolve, FAILED_LOOKUP_BACKOFF_MS));
  return adoOrgBaseUrl().catch(() => undefined);
}

/**
 * The ADO addresses for the entries that take an AdoUrls (the token paths that take a base URL instead use
 * adoOrgBaseUrl, which makes the same collection check):
 * - Services (`isHosted`): the Microsoft hosts for the org name (adoUrlsFor);
 * - Server: all five are the collection URL from the location service (adoUrlsForCollection), http allowed.
 * Anything that can't be resolved, including a Services host on a non-hosted page, gives null: the entry
 * then makes no call. NEVER dev.azure.com on Server.
 */
export async function resolveAdoUrls(deps: {
  isHosted: boolean;
  hostName: string;
  getBaseUrl: () => Promise<string | undefined>;
}): Promise<AdoUrls | null> {
  try {
    if (deps.isHosted) return adoUrlsFor(deps.hostName);
    const base = await deps.getBaseUrl();
    return base ? adoUrlsForCollection(base, { allowHttp: !deps.isHosted }) : null;
  } catch {
    return null;
  }
}

let adoUrlsPromise: Promise<AdoUrls | null> | undefined;

/** The page's ADO addresses (see resolveAdoUrls), kept once found; null is kept only for the back-off. */
export function pageAdoUrls(): Promise<AdoUrls | null> {
  if (adoUrlsPromise) return adoUrlsPromise;
  const host = SDK.getHost();
  const lookup = resolveAdoUrls({ isHosted: pageIsHosted(), hostName: host.name, getBaseUrl: adoOrgBaseUrl });
  adoUrlsPromise = keepIfFound(lookup, (v) => v === null, (stale) => {
    if (adoUrlsPromise === stale) adoUrlsPromise = undefined;
  });
  return adoUrlsPromise;
}

/**
 * Builds ADO's standard URL for an extension-contributed admin hub page
 * (the manifest's `settings-hub` contribution). Pure function for testability;
 * see getProjectSettingsUrl for the SDK-bound variant. **Flagged for
 * live verification**.
 */
export function projectSettingsUrl(orgBaseUrl: string, project: string, extensionFullId: string): string {
  return `${orgBaseUrl}/${project}/_settings/${extensionFullId}.settings-hub`;
}

/**
 * The project's settings page for Boardmate (template management), with
 * the project's NAME URL-encoded. `extensionFullId` is `publisher.extension` from
 * the SDK's context, since the dev and prod packages have different IDs. Unknown base URL,
 * name or ID → undefined (the field panel then hides "Manage templates…").
 */
export function manageTemplatesUrl(
  orgBaseUrl: string | undefined,
  projectName: string,
  extensionFullId: string,
): string | undefined {
  if (!orgBaseUrl || !projectName || !extensionFullId) return undefined;
  return projectSettingsUrl(orgBaseUrl, encodeURIComponent(projectName), extensionFullId);
}

/** Builds ADO's standard URL to a work item. Pure function for
 * testability, the same pattern as projectSettingsUrl. */
export function workItemUrl(orgBaseUrl: string, project: string, id: number): string {
  return `${orgBaseUrl}/${project}/_workitems/edit/${id}`;
}

/** The project's NAME (not GUID) — the URLs to boards/queries use the name. */
export function currentProjectName(): string {
  return SDK.getWebContext().project?.name ?? "";
}

/** The signed-in user's display name (for the greeting); "" if unknown. */
export function currentUserName(): string {
  try {
    return SDK.getUser().displayName ?? "";
  } catch {
    return "";
  }
}

/**
 * The link target for a known path (the project's NAME; unknown name → no link):
 * - iteration with a known team → the default team's taskboard
 *   `{org}/{project}/_sprints/taskboard/{team}/{the path's segments, split on backslash}`;
 * - otherwise a temporary query `{org}/{project}/_queries/query/?wiql=…` over everything
 *   UNDER the path (apostrophes are doubled in WIQL).
 * Everything is URL-encoded per segment. **Not verified live** (especially against ADO Server 2022).
 */
export function pathUrl(orgBaseUrl: string, project: string, ref: PathRef, team: string | undefined): string | undefined {
  if (!project) return undefined;
  const base = `${orgBaseUrl}/${encodeURIComponent(project)}`;
  if (ref.kind === "iteration" && team) {
    const segments = ref.path.split("\\").filter(Boolean).map(encodeURIComponent).join("/");
    return `${base}/_sprints/taskboard/${encodeURIComponent(team)}/${segments}`;
  }
  const field = ref.kind === "area" ? "System.AreaPath" : "System.IterationPath";
  const wiql =
    "SELECT [System.Id],[System.Title],[System.State] FROM WorkItems WHERE [System.TeamProject] = @project " +
    `AND [${field}] UNDER '${ref.path.replace(/'/g, "''")}' ORDER BY [System.ChangedDate] DESC`;
  return `${base}/_queries/query/?wiql=${encodeURIComponent(wiql)}`;
}

/** A query parameter in the host page's URL (for example `tab` from the hub's Prompt templates link); error → undefined. */
export async function getHostQueryParam(name: string): Promise<string | undefined> {
  try {
    const nav = await SDK.getService<IHostNavigationService>(HOST_NAVIGATION_SERVICE_ID);
    return (await nav.getQueryParams())[name];
  } catch {
    return undefined;
  }
}

/** Opens a link in a new browser tab through the host (Plan & billing's checkout and customer portal). */
export async function openInNewTab(url: string): Promise<void> {
  const nav = await SDK.getService<IHostNavigationService>(HOST_NAVIGATION_SERVICE_ID);
  nav.openNewWindow(url, "");
}

/**
 * The hub's Project context view (the manifest's `boards-hub`, `?view=context` is read by the hub). Pure function,
 * the same pattern as projectSettingsUrl; flagged for live verification.
 */
export function projectContextUrl(orgBaseUrl: string, project: string, extensionFullId: string): string {
  return `${orgBaseUrl}/${project}/_apps/hub/${extensionFullId}.boards-hub?view=context`;
}

/** The hub's Project context for the iframe's project, or "" if the ADO address couldn't be determined. */
export function getProjectContextUrl(orgBaseUrl: string | undefined): string {
  return orgBaseUrl ? projectContextUrl(orgBaseUrl, currentProjectId(), SDK.getExtensionContext().id) : "";
}

/** The installed extension's version (shown in Help). */
export function extensionVersion(): string {
  return SDK.getExtensionContext().version;
}

/** The project settings URL, or "" if the ADO address couldn't be determined. */
export function getProjectSettingsUrl(orgBaseUrl: string | undefined): string {
  return orgBaseUrl ? projectSettingsUrl(orgBaseUrl, currentProjectId(), SDK.getExtensionContext().id) : "";
}

type ExtensionDataManager = Awaited<ReturnType<IExtensionDataService["getExtensionDataManager"]>>;

let managerPromise: Promise<ExtensionDataManager> | undefined;
let managerCreatedAt = 0;

// The manager carries the access token it was created with. Iframes can live long
// (the work item form is reused between work items, the hub stays open), so
// renew it with margin before the token expires.
const MANAGER_TTL_MS = 10 * 60 * 1000;

/**
 * Shared Extension Data manager for the iframe. Creating it costs several
 * host round trips (service, token, manager) — before, it was redone for every
 * getDataStore/getTemplateStore call during loading. A failed
 * attempt isn't cached.
 */
export function extensionDataManager(): Promise<ExtensionDataManager> {
  if (!managerPromise || Date.now() - managerCreatedAt > MANAGER_TTL_MS) {
    managerCreatedAt = Date.now();
    const created = (async () => {
      const svc = await SDK.getService<IExtensionDataService>(EXTENSION_DATA_SERVICE_ID);
      return svc.getExtensionDataManager(SDK.getExtensionContext().id, await getToken());
    })();
    managerPromise = created;
    created.catch(() => {
      // Only clear if this is still the one cached — a late error
      // from an old manager must not throw away a newer, working one.
      if (managerPromise === created) managerPromise = undefined;
    });
  }
  return managerPromise;
}

/**
 * Is the document missing? ADO responds 404 (DocumentDoesNotExistException) — the shape of the error
 * that reaches the iframe via XDM isn't verified live, so both status and type name are accepted.
 */
export function isDocumentMissing(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const o = e as { status?: unknown; typeKey?: unknown; name?: unknown; serverError?: { typeKey?: unknown } };
  if (o.status === 404) return true;
  return [o.typeKey, o.name, o.serverError?.typeKey].some((k) => typeof k === "string" && /DoesNotExist/i.test(k));
}

const errorText = (e: unknown): string =>
  typeof e === "object" && e !== null && typeof (e as { message?: unknown }).message === "string"
    ? (e as { message: string }).message
    : String(e);

/**
 * __etag per document from the iframe's LATEST read (null = didn't exist), updated after our own saves. A save
 * sends it (or the __etag the saved value carries from the caller's own read), so a change by someone else since
 * that read makes the save fail instead of silently overwriting. Every read refreshes it: callers that read,
 * merge and write (saveSettings, the shared Insights report) then write on top of what they just read, and a
 * conflict doesn't stick for the iframe's life.
 */
const knownEtags = new Map<string, unknown>();

const hasEtag = (v: unknown): boolean => typeof v === "string" || typeof v === "number";

export async function getDataStore(): Promise<DataStore> {
  const mgr = await extensionDataManager();
  /** The document's current etag, or null if it doesn't exist. Other errors are thrown. */
  const readDoc = async (key: string): Promise<{ doc: unknown; etag: unknown } | null> => {
    try {
      const doc = (await mgr.getDocument(SETTINGS_COLLECTION, key)) as { __etag?: unknown } | undefined;
      return { doc, etag: doc?.__etag ?? null };
    } catch (e) {
      if (isDocumentMissing(e)) return null;
      // A read error isn't "no settings": then the page would show defaults
      // and a save would overwrite what actually exists.
      throw new Error(fill(settingsReadFailed(), { error: errorText(e) }));
    }
  };
  return {
    async getValue<T>(key: string): Promise<T | undefined> {
      const found = await readDoc(key);
      knownEtags.set(key, found ? found.etag : null);
      return found ? (found.doc as T) : undefined;
    },
    async setValue<T>(key: string, value: T): Promise<void> {
      // The value's own __etag (the caller's read) wins; else the etag from the latest read here; if the key
      // hasn't been read here, it's read now. (An update without a matching __etag is refused by ADO — observed: 400.)
      const { __etag: own, ...rest } = value as Record<string, unknown>;
      const etag = hasEtag(own) ? own : knownEtags.has(key) ? knownEtags.get(key) : ((await readDoc(key))?.etag ?? null);
      try {
        const saved = (await mgr.setDocument(SETTINGS_COLLECTION, {
          ...rest,
          id: key,
          ...(etag != null ? { __etag: etag } : {}),
        })) as { __etag?: unknown } | undefined;
        if (saved?.__etag !== undefined) knownEtags.set(key, saved.__etag);
        else knownEtags.delete(key);
      } catch (e) {
        // Has the document changed since we read it? Then it's a conflict, not an unknown error.
        const now = await readDoc(key).catch(() => undefined);
        if (now !== undefined && (now?.etag ?? null) !== etag) throw new Error(settingsConflict());
        throw new Error(fill(settingsWriteFailed(), { error: errorText(e) }));
      }
    },
  };
}

export async function getFormService(): Promise<IWorkItemFormService> {
  return SDK.getService<IWorkItemFormService>(WORK_ITEM_FORM_SERVICE_ID);
}

export async function readFieldValue(
  form: IWorkItemFormService,
  referenceName: string,
): Promise<string> {
  return formValueText(await form.getFieldValue(referenceName));
}

/** Writes to the form. ADO responds false when the field is read-only or
 * the value is invalid — that becomes an error, so nothing is counted as written needlessly. */
export function fieldWriter(form: IWorkItemFormService): FieldWriter {
  return {
    setFieldValue: async (referenceName, value) => {
      if ((await form.setFieldValue(referenceName, value)) === false) {
        throw new Error(fill(writeRefused(), { field: fieldTitle(referenceName) }));
      }
    },
  };
}

/** The host page's layout service (dialogs and panels with an `ms.vss-web.external-content` contribution and their own entry). */
const pageLayout = () => SDK.getService<IHostPageLayoutService>(HOST_PAGE_LAYOUT_SERVICE_ID);

/**
 * Insights from the field panel: the Boardmate sidebar (host-panel.ts) on its Insights tab. `onClose` gets the panel's
 * result (for example "run the template for the role"), no result when the host's close button closes it.
 */
export function openInsightsPanel(configuration: unknown, onClose: (result: unknown) => void): Promise<void> {
  return openSidebar(configuration, onClose);
}

/**
 * The result view (contribution `field-result-dialog`, entry `fieldresult`): a long field suggestion from the work
 * item panel next to the field's current value (P2), as a large side panel — ADO's custom dialogs have a fixed width
 * of about 480 px and no size option (checked live 2026-10-28). The host's title is the template's. Not light dismiss:
 * Use in field may be in progress. `onClose` gets "rerun", "done" or "cancel"; nothing when the host's close button closes it.
 */
export async function openFieldResultDialog(title: string, configuration: unknown, onClose: (result: unknown) => void): Promise<void> {
  (await pageLayout()).openPanel<unknown>(`${SDK.getExtensionContext().id}.field-result-dialog`, {
    title,
    configuration,
    size: PANEL_SIZE_LARGE,
    lightDismiss: false,
    onClose,
  });
}

/**
 * The export view for test questions (contribution `questions-dialog`, entry `testquestions`): a dialog, so the view
 * doesn't weigh down the hub's script. The dialog reads the list from the same localStorage (same origin).
 */
export async function openQuestionsDialog(projectId: string, onClose: () => void): Promise<void> {
  (await pageLayout()).openCustomDialog<unknown>(`${SDK.getExtensionContext().id}.questions-dialog`, {
    title: questionsTitle(),
    configuration: { projectId },
    lightDismiss: false,
    onClose,
  });
}
