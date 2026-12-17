import { checkFieldRoleMapping, type FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import { DEFAULT_DOC_CAPABILITIES, type DocCapabilities } from "@boardmate/shared/src/dto";
import { DEFAULT_INSIGHTS_SETTINGS, checkInsightsSettings, type InsightsSettings } from "@boardmate/shared/src/insights";

export { isEffectivelyEnabled, loadActivation, loadSettings, type DataStore, type Settings } from "./activation-store";
import { ORG_KEY, projectKey, type DataStore, type OrgDoc, type ProjectDoc, type Settings } from "./activation-store";

export async function saveSettings(
  ds: DataStore,
  projectId: string,
  patch: Partial<Settings>,
): Promise<void> {
  if (
    patch.activateEverywhere !== undefined ||
    patch.model !== undefined ||
    patch.enabledProjects !== undefined ||
    patch.language !== undefined
  ) {
    const org = (await ds.getValue<OrgDoc>(ORG_KEY)) ?? {};
    if (patch.activateEverywhere !== undefined) org.activateEverywhere = patch.activateEverywhere;
    if (patch.model !== undefined) org.model = patch.model;
    if (patch.enabledProjects !== undefined) org.enabledProjects = patch.enabledProjects;
    if (patch.language !== undefined) org.language = patch.language;
    await ds.setValue(ORG_KEY, org);
  }
  if (patch.projectEnabled !== undefined) {
    const proj = (await ds.getValue<ProjectDoc>(projectKey(projectId))) ?? {};
    proj.projectEnabled = patch.projectEnabled;
    await ds.setValue(projectKey(projectId), proj);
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
