// Whether Boardmate is on for a project: the org and project documents and the rule that combines them. Its own small
// module so the entries' initial scripts (the hub, the sidebar, the child generator) don't carry the rest of the
// settings store (field mapping, Insights checks), which only lazy parts need. settings-store.ts re-exports it.

import { parseUiLanguage, type UiLanguage } from "@boardmate/shared/src/ui-language";

// An old `backendUrl` in the org document is never read or written.
export interface Settings {
  projectEnabled: boolean;
  activateEverywhere: boolean;
  enabledProjects?: string[];
  model?: string;
  /** The organization's language (always set by loadSettings). */
  language?: UiLanguage;
}

export interface DataStore {
  getValue<T>(key: string): Promise<T | undefined>;
  setValue<T>(key: string, value: T): Promise<void>;
}

export interface OrgDoc {
  activateEverywhere?: boolean;
  enabledProjects?: string[];
  model?: string;
  language?: UiLanguage;
}

export interface ProjectDoc {
  projectEnabled?: boolean;
}

export const ORG_KEY = "org";
export const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
export const projectKey = (projectId: string) => `project:${projectId}`;

export async function loadSettings(ds: DataStore, projectId: string): Promise<Settings> {
  // Independent documents — fetch in parallel so the panel waits for one
  // network round trip instead of two.
  const [orgDoc, projDoc] = await Promise.all([
    ds.getValue<OrgDoc>(ORG_KEY),
    // No project (the organization page): there is no project document to read.
    projectId ? ds.getValue<ProjectDoc>(projectKey(projectId)) : undefined,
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
    language: parseUiLanguage(org.language),
  };
}

export function isEffectivelyEnabled(s: Settings, projectId?: string): boolean {
  if (s.activateEverywhere) return true;
  if (projectId && s.enabledProjects?.includes(projectId)) return true;
  return s.projectEnabled;
}

/**
 * Whether Boardmate is on for the project. A read error is thrown, never read as on: the caller shows an error with a
 * retry and sends nothing (fail closed, rule 18).
 */
export async function loadActivation(ds: DataStore, projectId: string): Promise<boolean> {
  return isEffectivelyEnabled(await loadSettings(ds, projectId), projectId);
}
