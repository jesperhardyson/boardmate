import { ADO_API_VERSION } from "@boardmate/shared";
import { adoFetch } from "../ado-fetch";
import { logError } from "@boardmate/shared/src/ai/log-sink";
import { sweepExpired } from "./user-cache";
import { scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";

/** What a field accepts: HTML (all formats) or plain text only. */
export type FieldKind = "html" | "text";

export interface FieldKindDeps {
  fetchFn: typeof fetch;
  now?: () => number;
}

/** A field from the project's field list (`_apis/wit/fields`). */
export interface ProjectFieldInfo {
  name: string;
  /** ADO's own type: string, html, plainText, identity, … */
  type: string;
  readOnly: boolean;
  /** ADO's own flags: identity fields and picklists don't accept free text. */
  isIdentity?: boolean;
  isPicklist?: boolean;
}

const TTL_MS = 30 * 60_000;
/** ADO field types that accept HTML. All others (string, plainText, identity, …) accept text only. */
const HTML_TYPES = new Set(["html", "history"]);

/**
 * The fields' kind (reference name → html/text) from the project's field list, with
 * the user's token and cached per org, user and project (scopeKey).
 * An error gives null (unknown) and is not cached.
 */
export class FieldKindService {
  private readonly now: () => number;
  private readonly cache = new Map<ScopedKey, { expires: number; fields: Map<string, ProjectFieldInfo> }>();

  constructor(private readonly deps: FieldKindDeps) {
    this.now = deps.now ?? Date.now;
  }

  async kind(projectId: string, caller: AdoCaller, refName: string): Promise<FieldKind | null> {
    const fields = await this.fields(projectId, caller);
    const info = fields?.get(refName.toLowerCase());
    return info ? (HTML_TYPES.has(info.type) ? "html" : "text") : null;
  }

  /** All the project's fields (key: lowercase reference name). null = unknown. */
  async fields(projectId: string, caller: AdoCaller): Promise<Map<string, ProjectFieldInfo> | null> {
    const key = scopeKey(caller, projectId);
    const now = this.now();
    const cached = this.cache.get(key);
    if (cached && cached.expires > now) return cached.fields;
    try {
      const res = await adoFetch(
        this.deps.fetchFn,
        `${caller.ado.ado}/${encodeURIComponent(projectId)}/_apis/wit/fields?api-version=${ADO_API_VERSION}`,
        { headers: { Authorization: `Bearer ${caller.token}` } },
      );
      if (!res.ok) throw new Error(`field list returned ${res.status}`);
      const value = ((await res.json()) as { value?: unknown } | null)?.value;
      if (!Array.isArray(value)) throw new Error("unexpected field list response");
      const fields = new Map<string, ProjectFieldInfo>();
      for (const f of value as {
        referenceName?: unknown;
        name?: unknown;
        type?: unknown;
        readOnly?: unknown;
        isIdentity?: unknown;
        isPicklist?: unknown;
      }[]) {
        if (typeof f?.referenceName !== "string" || typeof f.type !== "string") continue;
        // Reference names are case-insensitive in ADO.
        fields.set(f.referenceName.toLowerCase(), {
          name: typeof f.name === "string" ? f.name : f.referenceName,
          type: f.type,
          readOnly: f.readOnly === true,
          ...(f.isIdentity === true ? { isIdentity: true } : {}),
          ...(f.isPicklist === true ? { isPicklist: true } : {}),
        });
      }
      sweepExpired(this.cache, now, (e) => e.expires);
      this.cache.set(key, { expires: now + TTL_MS, fields });
      return fields;
    } catch (e) {
      logError("field-types.ts: field list", e);
      return null;
    }
  }
}
