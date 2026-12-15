import { ADO_API_VERSION, NON_TARGET_FIELDS, compareText } from "@boardmate/shared";
import { adoFetch } from "../ado-fetch";
import { logError } from "../../log-sink";
import type { ProjectFieldInfo } from "./field-types";
import { sweepExpired } from "./user-cache";
import { scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";

/** Fields the editor can target: html (all formats), string (plain text) or other. */
export type EditorFieldType = "html" | "string" | "other";

export interface EditorField {
  refName: string;
  name: string;
  type: EditorFieldType;
  /** Work item types in the project that have the field. */
  types: string[];
}

export interface ProjectFieldsDeps {
  fetchFn: typeof fetch;
  /** The project's field list with types (FieldKindService.fields, shared cache). null = unknown. */
  projectFields: (projectId: string, caller: AdoCaller) => Promise<Map<string, ProjectFieldInfo> | null>;
  now?: () => number;
}

const TTL_MS = 10 * 60_000;

/** A static list is needed: ADO reports e.g. System.Rev as writable (readOnly: false). */
export const READ_ONLY_SYSTEM_FIELDS = new Set(
  [
    "System.Id",
    "System.Rev",
    "System.AuthorizedDate",
    "System.RevisedDate",
    "System.CreatedDate",
    "System.CreatedBy",
    "System.ChangedDate",
    "System.ChangedBy",
    "System.Watermark",
    "System.TeamProject",
    "System.WorkItemType",
    "System.AuthorizedAs",
    "System.NodeName",
    "System.PersonId",
    "System.AreaId",
    "System.IterationId",
  ].map((r) => r.toLowerCase()),
);

/** History is append-only (a PATCH adds a comment), so "replace" doesn't work. */
const EXCLUDED_ADO_TYPES = new Set(["history"]);

/** Picklists, identity fields and workflow fields (State, Reason, the board) can
 * be read as variables but never be write targets: they become "other". */
function toType(info: ProjectFieldInfo | undefined, lowerRef: string): EditorFieldType {
  if (NON_TARGET_FIELDS.has(lowerRef) || info?.isIdentity || info?.isPicklist) return "other";
  if (info?.type === "html") return "html";
  if (info?.type === "string" || info?.type === "plainText") return "string";
  return "other";
}

/**
 * The union of the fields of all the project's work item types (no type names or
 * standard fields are hard-coded), with the user's token, cached per user
 * and project. An error gives null and is not cached.
 */
export class ProjectFieldsService {
  private readonly now: () => number;
  private readonly cache = new Map<ScopedKey, { expires: number; fields: EditorField[] }>();

  constructor(private readonly deps: ProjectFieldsDeps) {
    this.now = deps.now ?? Date.now;
  }

  async forProject(projectId: string, caller: AdoCaller): Promise<EditorField[] | null> {
    const key = scopeKey(caller, projectId);
    const now = this.now();
    const cached = this.cache.get(key);
    if (cached && cached.expires > now) return cached.fields;
    try {
      const [typeNames, projectFields] = await Promise.all([
        this.typeNames(projectId, caller),
        this.deps.projectFields(projectId, caller),
      ]);
      if (!projectFields) throw new Error("the project's field list is missing");
      const perType = await Promise.all(typeNames.map((t) => this.typeFields(projectId, caller, t)));

      const union = new Map<string, EditorField>();
      typeNames.forEach((typeName, i) => {
        for (const f of perType[i]) {
          const lower = f.refName.toLowerCase();
          const info = projectFields.get(lower);
          if (READ_ONLY_SYSTEM_FIELDS.has(lower) || info?.readOnly || (info && EXCLUDED_ADO_TYPES.has(info.type))) continue;
          const entry = union.get(lower) ?? {
            refName: f.refName,
            name: f.name ?? info?.name ?? f.refName,
            type: toType(info, lower),
            types: [],
          };
          entry.types.push(typeName);
          union.set(lower, entry);
        }
      });
      const fields = [...union.values()].sort((a, b) => compareText(a.name, b.name));
      sweepExpired(this.cache, now, (e) => e.expires);
      this.cache.set(key, { expires: now + TTL_MS, fields });
      return fields;
    } catch (e) {
      logError("project-fields.ts: project fields", e);
      return null;
    }
  }

  private async getValue(url: string, token: string): Promise<Record<string, unknown>[]> {
    const res = await adoFetch(this.deps.fetchFn, url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`${url.split("?")[0].split("/_apis/")[1]} returned ${res.status}`);
    const value = ((await res.json()) as { value?: unknown } | null)?.value;
    if (!Array.isArray(value)) throw new Error("unexpected response from ADO");
    return value as Record<string, unknown>[];
  }

  private async typeNames(projectId: string, caller: AdoCaller): Promise<string[]> {
    const base = `${caller.ado.ado}/${encodeURIComponent(projectId)}/_apis/wit`;
    const value = await this.getValue(`${base}/workitemtypes?api-version=${ADO_API_VERSION}`, caller.token);
    return value.map((t) => t.name).filter((n): n is string => typeof n === "string");
  }

  private async typeFields(projectId: string, caller: AdoCaller, type: string): Promise<{ refName: string; name?: string }[]> {
    const base = `${caller.ado.ado}/${encodeURIComponent(projectId)}/_apis/wit`;
    const value = await this.getValue(
      `${base}/workitemtypes/${encodeURIComponent(type)}/fields?api-version=${ADO_API_VERSION}`,
      caller.token,
    );
    const out: { refName: string; name?: string }[] = [];
    for (const f of value) {
      if (typeof f.referenceName !== "string") continue;
      out.push({ refName: f.referenceName, name: typeof f.name === "string" ? f.name : undefined });
    }
    return out;
  }
}
