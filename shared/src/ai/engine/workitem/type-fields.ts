import { ADO_API_VERSION, NON_TARGET_FIELDS } from "@boardmate/shared";
import { fieldKindFor, MAX_ALLOWED_VALUES, type FieldInfo } from "@boardmate/shared/src/custom-fields";
import { adoFetch } from "../ado-fetch";
import { logError } from "../../log-sink";
import type { ProjectFieldInfo } from "./field-types";
import { READ_ONLY_SYSTEM_FIELDS } from "./project-fields";
import { sweepExpired } from "./user-cache";
import { scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";

// A type's writable fields with kind and (for picklists) allowed values, for
// the chat's list_fields and suggestions for any field.
// The type's field list (with allowedValues) is merged with the project's field list, which
// has the ADO type and the isPicklist/isIdentity flags. The reference name is never interpreted.

export interface TypeFieldsDeps {
  fetchFn: typeof fetch;
  /** The project's field list (FieldKindService.fields, shared cache). null = unknown. */
  projectFields: (projectId: string, caller: AdoCaller) => Promise<Map<string, ProjectFieldInfo> | null>;
  now?: () => number;
}

const TTL_MS = 10 * 60_000;
const EXCLUDED_ADO_TYPES = new Set(["history"]);

export class TypeFieldsService {
  private readonly now: () => number;
  private readonly cache = new Map<ScopedKey, { expires: number; fields: FieldInfo[] }>();

  constructor(private readonly deps: TypeFieldsDeps) {
    this.now = deps.now ?? Date.now;
  }

  async forType(projectId: string, type: string, caller: AdoCaller): Promise<FieldInfo[] | null> {
    const key = scopeKey(caller, projectId, type.toLowerCase());
    const now = this.now();
    const hit = this.cache.get(key);
    if (hit && hit.expires > now) return hit.fields;
    try {
      const [res, project] = await Promise.all([
        adoFetch(
          this.deps.fetchFn,
          `${caller.ado.ado}/${encodeURIComponent(projectId)}/_apis/wit/workitemtypes/${encodeURIComponent(type)}/fields?$expand=allowedValues&api-version=${ADO_API_VERSION}`,
          { headers: { Authorization: `Bearer ${caller.token}` } },
        ),
        this.deps.projectFields(projectId, caller),
      ]);
      if (!res.ok) throw new Error(`type fields responded ${res.status}`);
      if (!project) throw new Error("project field list missing");
      const value = ((await res.json()) as { value?: unknown } | null)?.value;
      if (!Array.isArray(value)) throw new Error("unexpected type fields response");
      const fields: FieldInfo[] = [];
      for (const raw of value as Record<string, unknown>[]) {
        if (typeof raw?.referenceName !== "string") continue;
        const ref = raw.referenceName;
        const lower = ref.toLowerCase();
        const info = project.get(lower);
        if (!info || info.readOnly || READ_ONLY_SYSTEM_FIELDS.has(lower) || NON_TARGET_FIELDS.has(lower)) continue;
        if (EXCLUDED_ADO_TYPES.has(info.type)) continue;
        // Allowed values from ADO (Severity, Activity …) make the field a list even without isPicklist.
        const hasAllowed = Array.isArray(raw.allowedValues) && raw.allowedValues.length > 0;
        const kind = fieldKindFor(info.type, { ...info, isPicklist: info.isPicklist || hasAllowed });
        if (!kind) continue;
        const name = typeof raw.name === "string" && raw.name.trim() ? raw.name : info.name;
        const field: FieldInfo = { refName: ref, name, kind };
        if (kind === "pick") {
          field.allowed = (Array.isArray(raw.allowedValues) ? raw.allowedValues : [])
            .map((v) => (typeof v === "string" || typeof v === "number" ? String(v) : null))
            .filter((v): v is string => v !== null)
            .slice(0, MAX_ALLOWED_VALUES);
        }
        fields.push(field);
      }
      sweepExpired(this.cache, now, (e) => e.expires);
      this.cache.set(key, { expires: now + TTL_MS, fields });
      return fields;
    } catch (e) {
      logError("type-fields.ts: type fields", e);
      return null;
    }
  }
}
