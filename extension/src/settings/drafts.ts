import type { DocCapabilities, TypePair } from "@boardmate/shared";
import type { InsightsSettings } from "@boardmate/shared/src/insights";
import type { CodeSettings } from "@boardmate/shared/src/code-settings";
import type { FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import type { GeneratorOptions } from "@boardmate/shared/src/childgen-settings";

// Project settings drafts: the shell holds
// the saved state and the draft for each section saved with the shared save bar. The panels only change
// the draft. Pure functions, so counting and saving can be tested without the page.

/** Break down work item: enabled type pairs and the project's choices (the childgen:<project> document). */
export interface GeneratorSettings extends GeneratorOptions {
  pairs: TypePair[];
}

export interface SettingsState {
  enabled: boolean;
  /** null = couldn't be read; the section shows the error and is never saved (a Save would overwrite). */
  insights: InsightsSettings | null;
  /** null = couldn't be read (or no saved pairs and the discovery failed); never saved. */
  generator: GeneratorSettings | null;
  caps: DocCapabilities;
  code: CodeSettings | null;
  roles: FieldRoleMapping | null;
  /** Hidden organization and standard templates (hidden-org-templates:<project>). */
  hidden: string[];
}

export type Section = keyof SettingsState;
export const SECTIONS: readonly Section[] = ["enabled", "insights", "generator", "caps", "code", "roles", "hidden"];

/** Number of elements that differ between two lists (as sets). */
export function setDiff(a: readonly string[], b: readonly string[]): number {
  const sa = new Set(a);
  const sb = new Set(b);
  let n = 0;
  for (const x of sa) if (!sb.has(x)) n++;
  for (const x of sb) if (!sa.has(x)) n++;
  return n;
}

export const pairKey = (p: TypePair): string => `${p.parentType}\u0000${p.childType}\u0000${p.relation}`;

const diff = (a: unknown, b: unknown): number => (a === b ? 0 : 1);

/** null (all) versus a list counts as one change; two lists as sets. */
function listOrAll(a: readonly string[] | null | "all", b: readonly string[] | null | "all"): number {
  if (Array.isArray(a) && Array.isArray(b)) return setDiff(a, b);
  return Array.isArray(a) || Array.isArray(b) ? 1 : 0;
}

/** Number of changes in a section: a checkbox, a choice or a field choice counts as one. */
export function sectionChanges<K extends Section>(section: K, saved: SettingsState[K], draft: SettingsState[K]): number {
  switch (section) {
    case "enabled":
      return diff(saved, draft);
    case "insights": {
      const a = saved as InsightsSettings | null;
      const b = draft as InsightsSettings | null;
      if (!a || !b) return 0;
      return diff(a.enabled, b.enabled) + setDiff(a.checks, b.checks) + listOrAll(a.types, b.types);
    }
    case "generator": {
      const a = saved as GeneratorSettings | null;
      const b = draft as GeneratorSettings | null;
      if (!a || !b) return 0;
      return setDiff(a.pairs.map(pairKey), b.pairs.map(pairKey)) + diff(a.maxSuggestions, b.maxSuggestions) + diff(a.inheritPaths, b.inheritPaths);
    }
    case "caps": {
      const a = saved as DocCapabilities;
      const b = draft as DocCapabilities;
      return diff(a.wiki, b.wiki) + diff(a.adoDocs, b.adoDocs) + diff(a.repoDocs, b.repoDocs);
    }
    case "code": {
      const a = saved as CodeSettings | null;
      const b = draft as CodeSettings | null;
      if (!a || !b) return 0;
      // The diff choice only counts with pull requests on (what is written: see codeToSave).
      return (
        diff(a.enabled, b.enabled) +
        diff(a.pullRequests, b.pullRequests) +
        diff(a.files, b.files) +
        diff(a.pullRequests && a.diff, b.pullRequests && b.diff) +
        listOrAll(a.repos, b.repos)
      );
    }
    case "roles": {
      const a = saved as FieldRoleMapping | null;
      const b = draft as FieldRoleMapping | null;
      if (!a || !b) return 0;
      let n = 0;
      for (const type of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const ea = a[type] ?? {};
        const eb = b[type] ?? {};
        for (const role of new Set([...Object.keys(ea), ...Object.keys(eb)])) {
          const has = (e: object) => Object.hasOwn(e, role);
          const va = (ea as Record<string, string | null>)[role];
          const vb = (eb as Record<string, string | null>)[role];
          if (has(ea) !== has(eb) || va !== vb) n++;
        }
      }
      return n;
    }
    case "hidden":
      return setDiff(saved as string[], draft as string[]);
    default:
      return 0;
  }
}

/** Changes per section (only sections with changes). */
export function changedSections(saved: SettingsState, draft: SettingsState): Section[] {
  return SECTIONS.filter((s) => sectionChanges(s, saved[s], draft[s]) > 0);
}

export function totalChanges(saved: SettingsState, draft: SettingsState): number {
  return SECTIONS.reduce((n, s) => n + sectionChanges(s, saved[s], draft[s]), 0);
}

/** The code section as it is written: the diff is only on with pull requests on. */
export function codeToSave(v: CodeSettings): CodeSettings {
  return { ...v, diff: v.pullRequests && v.diff };
}

export type Persisters = { [K in Section]: (value: NonNullable<SettingsState[K]>) => Promise<void> };

export interface SaveOutcome {
  /** The new saved state: successful sections have the draft's value, failed ones the old value. */
  saved: SettingsState;
  failed: { section: Section; error: string }[];
}

/**
 * Saves the changed sections, each to its own document (in parallel). A section that fails
 * stays unsaved and is reported with its error; the others count as saved.
 */
export async function saveChanged(saved: SettingsState, draft: SettingsState, persist: Persisters): Promise<SaveOutcome> {
  const sections = changedSections(saved, draft).filter((s) => draft[s] !== null);
  const results = await Promise.allSettled(
    sections.map((s) => (persist[s] as (v: unknown) => Promise<void>)(s === "code" ? codeToSave(draft.code!) : draft[s])),
  );
  const next = { ...saved } as Record<Section, unknown>;
  const failed: SaveOutcome["failed"] = [];
  results.forEach((r, i) => {
    const s = sections[i]!;
    // The saved state records what was written (the code section is normalized), so it matches the next read.
    if (r.status === "fulfilled") next[s] = s === "code" ? codeToSave(draft.code!) : draft[s];
    else failed.push({ section: s, error: r.reason instanceof Error ? r.reason.message : String(r.reason) });
  });
  return { saved: next as unknown as SettingsState, failed };
}
