import type { CustomFieldKind, FieldInfo } from "./custom-fields";
import { isFieldRef } from "./prompt-templates";

// Roles per project: a
// small number of roles are mapped to the project's real fields. The suggestion is based on
// the standard fields the type actually has (in a fixed order per role), otherwise on
// name similarity with the role's synonyms, never on process or type names.
// The reference name is never interpreted (Custom.<GUID> occurs): the display name is compared.

export type FieldRole = "description" | "acceptance" | "repro" | "priority" | "size";
export const FIELD_ROLES: readonly FieldRole[] = ["description", "acceptance", "repro", "priority", "size"];

/** The standard fields per role, in order of preference (Agile, Scrum, CMMI and Basic differ). */
export const ROLE_STANDARD_FIELDS: Readonly<Record<FieldRole, readonly string[]>> = {
  description: ["System.Description"],
  acceptance: ["Microsoft.VSTS.Common.AcceptanceCriteria"],
  repro: ["Microsoft.VSTS.TCM.ReproSteps"],
  priority: ["Microsoft.VSTS.Common.Priority"],
  size: ["Microsoft.VSTS.Scheduling.StoryPoints", "Microsoft.VSTS.Scheduling.Effort", "Microsoft.VSTS.Scheduling.Size"],
};

const TEXT_ROLES: readonly FieldRole[] = ["description", "acceptance", "repro"];

/** The text role whose standard field a standard target is, otherwise null. */
export function roleForStandardTarget(target: string | null | undefined): FieldRole | null {
  if (!target) return null;
  return TEXT_ROLES.find((r) => ROLE_STANDARD_FIELDS[r].some((f) => f.toLowerCase() === target.toLowerCase())) ?? null;
}

/** Words in the display name that suggest the role (lowercase; part of a word is enough). */
export const ROLE_SYNONYMS: Readonly<Record<FieldRole, readonly string[]>> = {
  description: ["description"],
  acceptance: ["acceptance", "criteria"],
  repro: ["repro", "reproduce", "steps to"],
  priority: ["priority", "prio"],
  size: ["estimat", "points", "effort", "size"],
};

/** Which kinds a role accepts. */
export const ROLE_KINDS: Readonly<Record<FieldRole, readonly CustomFieldKind[]>> = {
  description: ["html"],
  acceptance: ["html"],
  repro: ["html"],
  priority: ["integer", "pick"],
  size: ["number", "integer"],
};

export interface RoleSuggestion {
  ref: string;
  source: "standard" | "name" | "admin";
}

/** Per type: role → reference name, or null when the admin chose "none". */
export type FieldRoleMapping = Record<string, Partial<Record<FieldRole, string | null>>>;

const fits = (role: FieldRole, f: FieldInfo) => f.kind !== null && ROLE_KINDS[role].includes(f.kind);

export function suggestRole(role: FieldRole, typeFields: readonly FieldInfo[]): RoleSuggestion | null {
  for (const ref of ROLE_STANDARD_FIELDS[role]) {
    const hit = typeFields.find((f) => f.refName.toLowerCase() === ref.toLowerCase() && fits(role, f));
    if (hit) return { ref: hit.refName, source: "standard" };
  }
  const words = ROLE_SYNONYMS[role];
  const byName = typeFields.find((f) => fits(role, f) && words.some((w) => f.name.toLowerCase().includes(w)));
  return byName ? { ref: byName.refName, source: "name" } : null;
}

export function resolveRole(
  role: FieldRole,
  type: string,
  typeFields: readonly FieldInfo[],
  mapping: FieldRoleMapping | null,
): RoleSuggestion | null {
  const entry = mapping
    ? Object.entries(mapping).find(([t]) => t.toLowerCase() === type.toLowerCase())?.[1]
    : undefined;
  if (entry && Object.hasOwn(entry, role)) {
    const chosen = entry[role];
    if (chosen === null) return null;
    const hit = typeFields.find((f) => f.refName.toLowerCase() === String(chosen).toLowerCase() && fits(role, f));
    if (hit) return { ref: hit.refName, source: "admin" };
  }
  return suggestRole(role, typeFields);
}

const MAX_TYPES = 200;

/** The mapping from Extension Data, with only known roles and valid reference names. Wrong shape → null. */
export function checkFieldRoleMapping(x: unknown): FieldRoleMapping | null {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return null;
  const out: FieldRoleMapping = {};
  for (const [type, roles] of Object.entries(x).slice(0, MAX_TYPES)) {
    if (!type || type.length > 128 || typeof roles !== "object" || roles === null || Array.isArray(roles)) continue;
    const entry: Partial<Record<FieldRole, string | null>> = {};
    for (const role of FIELD_ROLES) {
      const v = (roles as Record<string, unknown>)[role];
      if (v === null) entry[role] = null;
      else if (typeof v === "string" && isFieldRef(v)) entry[role] = v;
    }
    out[type] = entry;
  }
  return out;
}
