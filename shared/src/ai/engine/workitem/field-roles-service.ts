import type { FieldInfo } from "@boardmate/shared/src/custom-fields";
import { scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";
import {
  FIELD_ROLES,
  ROLE_KINDS,
  resolveRole,
  suggestRole,
  type FieldRole,
  type FieldRoleMapping,
  type RoleSuggestion,
} from "@boardmate/shared/src/field-roles";

// Roles per project: the type's fields (TypeFieldsService)
// plus the admin's mapping (Extension Data). All with the user's token.

export interface FieldRolesDeps {
  typeFields: { forType(projectId: string, type: string, caller: AdoCaller): Promise<FieldInfo[] | null> };
  /** The admin's mapping; null = missing or unreadable (the suggestions apply). */
  readMapping(projectId: string, caller: AdoCaller): Promise<FieldRoleMapping | null>;
  /** The project's type names. */
  listTypes(projectId: string, caller: AdoCaller): Promise<string[]>;
  /** Type name → color (type appearance); only for the table's type dot. Errors give no color. */
  typeColors?(projectId: string, caller: AdoCaller): Promise<Record<string, string | null>>;
  /** The types in ADO's hidden category (flagged in the table). Errors flag none. */
  hiddenTypes?(projectId: string, caller: AdoCaller): Promise<string[]>;
  now?: () => number;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const MAPPING_TTL_MS = 60_000;
const TEXT_ROLES: readonly FieldRole[] = ["description", "acceptance", "repro"];

export interface RoleCell {
  current: RoleSuggestion | null;
  suggested: RoleSuggestion | null;
  candidates: { ref: string; name: string }[];
}

export interface RoleRow {
  type: string;
  /** The type's color (#rrggbb) when known. */
  color?: string;
  /** In ADO's hidden category (Code Review, Feedback, Test Plan …): the panel shows it only under "Show all types". */
  hidden?: true;
  roles: Record<FieldRole, RoleCell>;
}

export class FieldRolesService {
  private readonly mappings = new Map<ScopedKey, { expires: number; value: FieldRoleMapping | null }>();
  constructor(private readonly deps: FieldRolesDeps) {}

  /** The admin's mapping, short cache per org, user, project and extension (one read per minute, not per search). */
  private async mapping(projectId: string, caller: AdoCaller): Promise<FieldRoleMapping | null> {
    const now = (this.deps.now ?? Date.now)();
    // The mapping is the extension's own Extension Data: prod and dev in one org have their own.
    const key = scopeKey(caller, projectId, caller.extensionId ?? "");
    const hit = this.mappings.get(key);
    if (hit && hit.expires > now) return hit.value;
    const value = await this.deps.readMapping(projectId, caller);
    for (const [k, v] of this.mappings) if (v.expires <= now) this.mappings.delete(k);
    this.mappings.set(key, { expires: now + MAPPING_TTL_MS, value });
    return value;
  }

  /** The roles' text fields (description, acceptance criteria, repro steps) across the project's types, for free-text search. */
  async textFields(projectId: string, caller: AdoCaller): Promise<string[]> {
    const [types, mapping] = await Promise.all([this.deps.listTypes(projectId, caller), this.mapping(projectId, caller)]);
    const out = new Set<string>();
    for (const type of types) {
      const fields = await this.deps.typeFields.forType(projectId, type, caller);
      if (!fields) continue;
      for (const role of TEXT_ROLES) {
        const ref = resolveRole(role, type, fields, mapping)?.ref;
        if (ref) out.add(ref);
      }
    }
    return [...out];
  }

  /** The role's field for the type; null = no mapping; undefined = unknown (the type's fields could not be read). */
  async resolve(projectId: string, type: string, role: FieldRole, caller: AdoCaller): Promise<string | null | undefined> {
    const [fields, mapping] = await Promise.all([
      this.deps.typeFields.forType(projectId, type, caller),
      this.mapping(projectId, caller),
    ]);
    if (!fields) return undefined;
    return resolveRole(role, type, fields, mapping)?.ref ?? null;
  }

  /** The table for the Fields tab; null if the types cannot be read. */
  async table(projectId: string, caller: AdoCaller): Promise<RoleRow[] | null> {
    // The Fields tab table always rereads the mapping (the admin sees what was saved).
    const [types, mapping, colors, hiddenList] = await Promise.all([
      this.deps.listTypes(projectId, caller),
      this.deps.readMapping(projectId, caller),
      this.deps.typeColors ? this.deps.typeColors(projectId, caller).catch(() => ({})) : Promise.resolve({}),
      this.deps.hiddenTypes ? this.deps.hiddenTypes(projectId, caller).catch(() => [] as string[]) : Promise.resolve([] as string[]),
    ]);
    const hidden = new Set(hiddenList.map((t) => t.toLowerCase()));
    if (types.length === 0) return null;
    const colorOf = (type: string): { color?: string } => {
      const c = Object.hasOwn(colors, type) ? (colors as Record<string, string | null>)[type] : null;
      return typeof c === "string" && HEX_COLOR.test(c) ? { color: c } : {};
    };
    const rows = await Promise.all(
      types.map(async (type): Promise<RoleRow | null> => {
        const fields = await this.deps.typeFields.forType(projectId, type, caller);
        if (!fields) return null;
        const roles = {} as Record<FieldRole, RoleCell>;
        for (const role of FIELD_ROLES) {
          roles[role] = {
            current: resolveRole(role, type, fields, mapping),
            suggested: suggestRole(role, fields),
            candidates: fields
              .filter((f) => f.kind !== null && ROLE_KINDS[role].includes(f.kind))
              .map((f) => ({ ref: f.refName, name: f.name })),
          };
        }
        return { type, ...colorOf(type), ...(hidden.has(type.toLowerCase()) ? { hidden: true as const } : {}), roles };
      }),
    );
    return rows.filter((r): r is RoleRow => r !== null);
  }
}
