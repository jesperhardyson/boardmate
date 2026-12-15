import { checkFieldRoleMapping, type FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import { DEFAULT_DOC_CAPABILITIES, type DocCapabilities } from "@boardmate/shared/src/dto";
import { DEFAULT_INSIGHTS_SETTINGS, checkInsightsSettings, type InsightsSettings } from "@boardmate/shared/src/insights";

// An old `backendUrl` in the org document is never read or written.
export interface Settings {
  projectEnabled: boolean;
  activateEverywhere: boolean;
  enabledProjects?: string[];
  model?: string;
}

export interface DataStore {
  getValue<T>(key: string): Promise<T | undefined>;
  setValue<T>(key: string, value: T): Promise<void>;
}

interface OrgDoc {
  activateEverywhere?: boolean;
  enabledProjects?: string[];
  model?: string;
}

interface ProjectDoc {
  projectEnabled?: boolean;
}

const ORG_KEY = "org";
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const projectKey = (projectId: string) => `project:${projectId}`;

export async function loadSettings(ds: DataStore, projectId: string): Promise<Settings> {
  // Independent documents — fetch in parallel so the panel waits for one
  // network round trip instead of two.
  const [orgDoc, projDoc] = await Promise.all([
    ds.getValue<OrgDoc>(ORG_KEY),
    ds.getValue<ProjectDoc>(projectKey(projectId)),
  ]);
  // Anyone with the extension can write these documents: a value of the wrong type gives the default (a string
  // enabledProjects must never substring-match a project ID).
  const org = (isRecord(orgDoc) ? orgDoc : {}) as Record<string, unknown>;
  const proj = (isRecord(projDoc) ? projDoc : {}) as Record<string, unknown>;
  return {
    projectEnabled: proj.projectEnabled === true,
    activateEverywhere: org.activateEverywhere === true,
    enabledProjects: Array.isArray(org.enabledProjects) ? org.enabledProjects.filter((x): x is string => typeof x === "string") : undefined,
    model: typeof org.model === "string" ? org.model : undefined,
  };
}

export async function saveSettings(
  ds: DataStore,
  projectId: string,
  patch: Partial<Settings>,
): Promise<void> {
  if (
    patch.activateEverywhere !== undefined ||
    patch.model !== undefined ||
    patch.enabledProjects !== undefined
  ) {
    const org = (await ds.getValue<OrgDoc>(ORG_KEY)) ?? {};
    if (patch.activateEverywhere !== undefined) org.activateEverywhere = patch.activateEverywhere;
    if (patch.model !== undefined) org.model = patch.model;
    if (patch.enabledProjects !== undefined) org.enabledProjects = patch.enabledProjects;
    await ds.setValue(ORG_KEY, org);
  }
  if (patch.projectEnabled !== undefined) {
    const proj = (await ds.getValue<ProjectDoc>(projectKey(projectId))) ?? {};
    proj.projectEnabled = patch.projectEnabled;
    await ds.setValue(projectKey(projectId), proj);
  }
}

export function isEffectivelyEnabled(s: Settings, projectId?: string): boolean {
  if (s.activateEverywhere) return true;
  if (projectId && s.enabledProjects?.includes(projectId)) return true;
  return s.projectEnabled;
}

/**
 * Whether Boardmate is on for the project A read error
 * counts as on: users are never locked out because Extension Data can't be read.
 */
export async function loadActivation(ds: DataStore, projectId: string): Promise<boolean> {
  try {
    return isEffectivelyEnabled(await loadSettings(ds, projectId), projectId);
  } catch {
    return true;
  }
}

// The same document the chat reads (chat-local/settings-readers.ts).
const capabilitiesKey = (projectId: string) => `capabilities:${projectId}`;

export async function loadDocCapabilities(ds: DataStore, projectId: string): Promise<DocCapabilities> {
  const doc = await ds.getValue<Partial<Record<keyof DocCapabilities, unknown>>>(capabilitiesKey(projectId));
  const pick = (k: keyof DocCapabilities): boolean =>
    typeof doc?.[k] === "boolean" ? (doc[k] as boolean) : DEFAULT_DOC_CAPABILITIES[k];
  return { wiki: pick("wiki"), adoDocs: pick("adoDocs"), repoDocs: pick("repoDocs") };
}

export async function saveDocCapabilities(
  ds: DataStore,
  projectId: string,
  caps: DocCapabilities,
): Promise<void> {
  await ds.setValue(capabilitiesKey(projectId), caps);
}

// The same document the engine reads (chat-local/settings-readers.ts).
const fieldRolesKey = (projectId: string) => `fieldroles:${projectId}`;

export async function loadFieldRoles(ds: DataStore, projectId: string): Promise<FieldRoleMapping> {
  const doc = await ds.getValue<{ roles?: unknown }>(fieldRolesKey(projectId));
  return checkFieldRoleMapping(doc?.roles) ?? {};
}

export async function saveFieldRoles(ds: DataStore, projectId: string, roles: FieldRoleMapping): Promise<void> {
  await ds.setValue(fieldRolesKey(projectId), { roles });
}

// The same document Insights reads (insights-local).
const insightsKey = (projectId: string) => `insights:${projectId}`;

export async function loadInsightsSettings(ds: DataStore, projectId: string): Promise<InsightsSettings> {
  const doc = await ds.getValue<unknown>(insightsKey(projectId));
  return checkInsightsSettings(doc) ?? DEFAULT_INSIGHTS_SETTINGS;
}

export async function saveInsightsSettings(ds: DataStore, projectId: string, s: InsightsSettings): Promise<void> {
  await ds.setValue(insightsKey(projectId), { enabled: s.enabled, checks: s.checks, types: s.types });
}
