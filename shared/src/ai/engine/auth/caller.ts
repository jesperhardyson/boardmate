import type { AdoIdentity, OrgIdentity } from "./identity";
import type { AdoUrls } from "./ado-urls";

/**
 * Who is calling ADO on this request: the user's token, the verified user and org, and the org's hosts.
 * Built only from a validated identity (callerOf); services build every ADO URL from `ado` and every
 * cache key with scopeKey or orgKey.
 */
export interface AdoCaller {
  token: string;
  userId: string;
  org: OrgIdentity;
  ado: AdoUrls;
  /**
   * The calling extension's id (`boardmate` or `boardmate-preview`), from the extension context. Extension Data is
   * read from this extension; undefined (unit tests) means the readers' configured default. Settings-derived caches
   * add it to their key.
   */
  extensionId?: string;
}

export function callerOf(identity: AdoIdentity, token: string, extensionId?: string): AdoCaller {
  return { token, userId: identity.userId, org: identity.org, ado: identity.ado, ...(extensionId ? { extensionId } : {}) };
}

const SEP = "\0";

declare const scoped: unique symbol;

/**
 * A cache key that begins with the verified org id. Only scopeKey and orgKey return one, so a cache typed
 * `Map<ScopedKey, …>` cannot be filled with a plain string (e.g. `caller.userId`): the compiler rejects it.
 */
export type ScopedKey = string & { readonly [scoped]: true };

function part(value: string, what: string): string {
  if (value.includes(SEP)) throw new Error(`cache key: the ${what} contains the separator`);
  return value;
}

function orgPart(id: string): string {
  if (!id) throw new Error("cache key: the org id is missing");
  return part(id, "org id");
}

/** `${org.id}\0${userId}\0${parts.join("\0")}` — the only cache-key builder for per-user ADO data. */
export function scopeKey(c: Pick<AdoCaller, "org" | "userId">, ...parts: string[]): ScopedKey {
  return [orgPart(c.org.id), part(c.userId, "user id"), ...parts].join(SEP) as ScopedKey;
}

/** `${org.id}\0${parts.join("\0")}` — for org-wide, non-user data (icons, search availability). */
export function orgKey(org: Pick<OrgIdentity, "id">, ...parts: string[]): ScopedKey {
  return [orgPart(org.id), ...parts].join(SEP) as ScopedKey;
}
