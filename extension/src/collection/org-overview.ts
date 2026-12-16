import { DEFAULT_DOC_CAPABILITIES } from "@boardmate/shared/src/dto";
import { checkInsightsSettings, DEFAULT_INSIGHTS_SETTINGS } from "@boardmate/shared/src/insights";
import { checkCodeSettings } from "@boardmate/shared/src/code-settings";
import type { AdoProject } from "../api/projects-client";
import { fill, t } from "../i18n/en-org";

// The organization's page: the scope and the
// project overview. Pure functions; reading takes an Extension Data manager so it can be tested without the SDK.

export type OrgMode = "off" | "all" | "selected";

/** The organization document's scope (`org`: activateEverywhere, enabledProjects) as a draft. */
export interface OrgScope {
  mode: OrgMode;
  /** Selected projects (IDs). Only the "selected" mode uses them. */
  projects: string[];
}

export const MAX_OVERVIEW_PROJECTS = 100;

export type SourceKey = "wiki" | "repoDocs" | "code";

/** What the project has turned on in its own settings. */
export interface ProjectFacts {
  projectEnabled: boolean;
  insights: boolean;
  /** Breakdowns turned on (type pairs). */
  pairs: number;
  sources: SourceKey[];
  ownTemplates: number;
  /** Hidden organization and standard templates. */
  hidden: string[];
}

export interface OverviewRow {
  id: string;
  name: string;
  /** null = one of the project's documents had the wrong shape. */
  facts: ProjectFacts | null;
}

export interface Overview {
  rows: OverviewRow[];
  /** Number of projects in ADO's list (more than the rows when the cap is reached). */
  total: number;
}

export type Active = "org" | "project" | "off";

class Unreadable extends Error {}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

function factsOf(get: (key: string) => unknown, ownTemplates: number): ProjectFacts {
  const project = get("project");
  if (project !== undefined && (!isRecord(project) || (project.projectEnabled !== undefined && typeof project.projectEnabled !== "boolean"))) {
    throw new Unreadable();
  }
  const insightsDoc = get("insights");
  const insights = insightsDoc === undefined ? DEFAULT_INSIGHTS_SETTINGS : checkInsightsSettings(insightsDoc);
  if (!insights) throw new Unreadable();

  const childgen = get("childgen");
  let pairs = 0;
  if (childgen !== undefined) {
    if (!isRecord(childgen) || (childgen.pairs !== undefined && !Array.isArray(childgen.pairs))) throw new Unreadable();
    pairs = Array.isArray(childgen.pairs) ? childgen.pairs.length : 0;
  }

  // Same reading as loadDocCapabilities: a value that isn't true/false gives the default.
  const caps = get("capabilities");
  const cap = (k: "wiki" | "repoDocs") =>
    isRecord(caps) && typeof caps[k] === "boolean" ? (caps[k] as boolean) : DEFAULT_DOC_CAPABILITIES[k];

  const codeDoc = get("code");
  let code = false;
  if (codeDoc !== undefined) {
    const c = checkCodeSettings(codeDoc);
    if (!c) throw new Unreadable();
    // Same as the engine: without repos (an empty list) no code tools are offered.
    code = c.enabled && (c.repos === "all" || c.repos.length > 0);
  }

  const hiddenDoc = get("hidden-org-templates");
  let hidden: string[] = [];
  if (hiddenDoc !== undefined) {
    if (!isRecord(hiddenDoc) || (hiddenDoc.hiddenIds !== undefined && !Array.isArray(hiddenDoc.hiddenIds))) throw new Unreadable();
    hidden = [...new Set(((hiddenDoc.hiddenIds as unknown[] | undefined) ?? []).filter((x): x is string => typeof x === "string"))];
  }

  // The Azure DevOps help (adoDocs) is no longer a source: its saved setting does nothing and isn't listed.
  const sources = (["wiki", "repoDocs"] as const).filter(cap) as SourceKey[];
  if (code) sources.push("code");
  return {
    projectEnabled: isRecord(project) && project.projectEnabled === true,
    insights: insights.enabled,
    pairs,
    sources,
    ownTemplates,
    hidden,
  };
}

/**
 * The overview from the collection's documents: `settings` (all projects' settings) and `prompt-templates-project`
 * (the projects' templates, `tmpl:<project>:<id>`). Only the projects in ADO's list, at most MAX_OVERVIEW_PROJECTS.
 */
const INSIGHTS_REPORT_ID = /^insights:[^:]+:/;

export function buildOverview(projects: readonly AdoProject[], settingsDocs: readonly unknown[], templateDocs: readonly unknown[]): Overview {
  const byId = new Map<string, unknown>();
  // The collection also holds one shared Insights report per analyzed work item (`insights:<project>:<id>`): not
  // settings, so they're skipped before anything else (the project's own `insights:<project>` stays).
  for (const d of settingsDocs) if (isRecord(d) && typeof d.id === "string" && !INSIGHTS_REPORT_ID.test(d.id)) byId.set(d.id, d);
  const templateCount = new Map<string, number>();
  for (const d of templateDocs) {
    const m = isRecord(d) && typeof d.id === "string" ? /^tmpl:([^:]+):/.exec(d.id) : null;
    if (m) templateCount.set(m[1]!, (templateCount.get(m[1]!) ?? 0) + 1);
  }
  const rows = projects.slice(0, MAX_OVERVIEW_PROJECTS).map((p): OverviewRow => {
    try {
      return { id: p.id, name: p.name, facts: factsOf((kind) => byId.get(`${kind}:${p.id}`), templateCount.get(p.id) ?? 0) };
    } catch (e) {
      if (e instanceof Unreadable) return { id: p.id, name: p.name, facts: null };
      throw e;
    }
  });
  return { rows, total: projects.length };
}

export interface DocumentReader {
  getDocuments(collectionName: string): Promise<unknown[]>;
}

/** Two reads with the user's token. A collection never written to is empty; other errors are thrown. */
export async function loadOverview(mgr: DocumentReader, projects: readonly AdoProject[], isMissing: (e: unknown) => boolean): Promise<Overview> {
  const read = async (collection: string) => {
    try {
      return await mgr.getDocuments(collection);
    } catch (e) {
      if (isMissing(e)) return [];
      throw e;
    }
  };
  const settings = await read("settings");
  const templates = await read("prompt-templates-project");
  return buildOverview(projects, settings, templates);
}

/** Who turns on the project with the draft's scope. */
export function activeFor(scope: OrgScope, row: OverviewRow): Active {
  if (scope.mode === "all" || (scope.mode === "selected" && scope.projects.includes(row.id))) return "org";
  return row.facts?.projectEnabled ? "project" : "off";
}

/** The row in Which projects: what's turned on, "Off" or "Couldn't read". */
export function shortSummary(row: OverviewRow, active: Active): string {
  if (!row.facts) return t("unreadable");
  if (active === "off") return t("active.off");
  const f = row.facts;
  const parts = [
    ...(f.insights ? [t("feature.insights")] : []),
    ...(f.pairs > 0 ? [t("feature.generator")] : []),
    ...f.sources.map((s) => t(`src.${s}`)),
  ];
  return parts.length ? parts.join(" · ") : t("none");
}

export interface OverviewCells {
  active: string;
  insights: string;
  generator: string;
  sources: string;
  templates: string;
}

/** The project overview's columns. A project that's off has — in all columns except On. `scope` is "organization" or
 * "collection" (the page's wording). */
export function overviewCells(row: OverviewRow, active: Active, scope: string): OverviewCells {
  const none = t("none");
  const activeText = fill(t(`active.${active}`), { scope });
  // Unreadable documents: whether the project turned it on itself can't be known, so On shows only the organization's choice.
  if (!row.facts) return { active: active === "org" ? activeText : none, insights: t("unreadable"), generator: none, sources: none, templates: none };
  if (active === "off") return { active: activeText, insights: none, generator: none, sources: none, templates: none };
  const f = row.facts;
  const templates = [
    ...(f.ownTemplates > 0 ? [fill(t("overview.own"), { n: f.ownTemplates })] : []),
    ...(f.hidden.length === 1 ? [t("overview.hiddenOne")] : f.hidden.length > 1 ? [fill(t("overview.hidden"), { n: f.hidden.length })] : []),
  ];
  return {
    active: activeText,
    insights: f.insights ? t("yes") : none,
    generator: f.pairs === 1 ? t("overview.pairsOne") : f.pairs > 1 ? fill(t("overview.pairs"), { n: f.pairs }) : none,
    sources: f.sources.length ? f.sources.map((s) => t(`src.${s}`)).join(", ") : none,
    templates: templates.length ? templates.join(" · ") : none,
  };
}

/** Template ID → number of projects that hide the template. */
export function hiddenCounts(overview: Overview): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of overview.rows) for (const id of r.facts?.hidden ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

/** Changes to the scope: the mode is one change; in Selected mode each project that differs counts. */
export function scopeChanges(saved: OrgScope, draft: OrgScope): number {
  let n = saved.mode === draft.mode ? 0 : 1;
  if (draft.mode === "selected" && saved.mode === "selected") {
    const a = new Set(saved.projects);
    const b = new Set(draft.projects);
    for (const x of a) if (!b.has(x)) n++;
    for (const x of b) if (!a.has(x)) n++;
  }
  return n;
}

/** The organization document's values from the draft. */
export function scopeToSettings(scope: OrgScope): { activateEverywhere: boolean; enabledProjects: string[] } {
  return { activateEverywhere: scope.mode === "all", enabledProjects: scope.mode === "selected" ? scope.projects : [] };
}

/** The draft from the organization document. */
export function scopeFromSettings(s: { activateEverywhere: boolean; enabledProjects?: string[] }): OrgScope {
  const projects = s.enabledProjects ?? [];
  return { mode: s.activateEverywhere ? "all" : projects.length > 0 ? "selected" : "off", projects };
}
