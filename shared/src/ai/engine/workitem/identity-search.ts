import { ADO_API_VERSION } from "@boardmate/shared";
import { adoFetch } from "../ado-fetch";
import { sweepExpired } from "./user-cache";
import { identityId, type PersonCandidate } from "./project-people";
import { scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";

export interface IdentitySearchDeps {
  fetchFn: typeof fetch;
  now?: () => number;
}

/** At most this many candidates are returned. */
export const MAX_IDENTITY_CANDIDATES = 10;
/** A 401/403/404 is cached this long (probably a missing vso.identity scope). */
const NEGATIVE_TTL_MS = 10 * 60_000;
const NEGATIVE_STATUSES = new Set([401, 403, 404]);
const API_VERSION = ADO_API_VERSION;
const MAX_FIELD_LENGTH = 200;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" && v.length <= MAX_FIELD_LENGTH ? v : null);

interface RawIdentity {
  id?: unknown;
  providerDisplayName?: unknown;
  customDisplayName?: unknown;
  isActive?: unknown;
  isContainer?: unknown;
  properties?: { Account?: { $value?: unknown }; Mail?: { $value?: unknown } };
}

/** Identity → candidate. Groups, inactive accounts and entries without a name or username → null. */
function toCandidate(raw: unknown): PersonCandidate | null {
  if (typeof raw !== "object" || raw === null) return null;
  const i = raw as RawIdentity;
  if (i.isContainer === true || i.isActive === false) return null;
  const displayName = str(i.providerDisplayName) ?? str(i.customDisplayName);
  const uniqueName = str(i.properties?.Account?.$value) ?? str(i.properties?.Mail?.$value);
  return displayName && uniqueName ? { displayName, uniqueName, ...identityId(i.id) } : null;
}

/**
 * People search in ADO's identities (`vso.identity`) — the same selection as ADO's
 * own Assigned To picker. `"unavailable"` when the scope is missing or the search
 * fails; the caller then falls back to the project's assigned people.
 * The response shape is based on ADO's documentation and not live-verified against
 * Server 2022. 401/403/404 are negatively cached per org and user for
 * 10 minutes; 5xx and network errors are not cached. Hits are never cached.
 */
export class IdentitySearch {
  private readonly now: () => number;
  /** Key: scopeKey(caller) (org and user). Readable for tests (the sweep). */
  readonly unavailable = new Map<ScopedKey, { expires: number }>();

  constructor(private readonly deps: IdentitySearchDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** The URL is the caller's identity host (vssps.dev.azure.com/{org}). */
  async search(query: string, caller: AdoCaller): Promise<PersonCandidate[] | "unavailable"> {
    const now = this.now();
    const key = scopeKey(caller);
    const cached = this.unavailable.get(key);
    if (cached && cached.expires > now) return "unavailable";
    try {
      const url =
        `${caller.ado.identity}/_apis/identities?searchFilter=General` +
        `&filterValue=${encodeURIComponent(query)}&queryMembership=None&api-version=${API_VERSION}`;
      const res = await adoFetch(this.deps.fetchFn, url, { headers: { Authorization: `Bearer ${caller.token}` } });
      if (!res.ok) {
        if (NEGATIVE_STATUSES.has(res.status)) {
          sweepExpired(this.unavailable, now, (e) => e.expires);
          this.unavailable.set(key, { expires: now + NEGATIVE_TTL_MS });
        }
        return "unavailable";
      }
      const value = ((await res.json()) as { value?: unknown } | null)?.value;
      const out: PersonCandidate[] = [];
      const seen = new Set<string>();
      for (const raw of Array.isArray(value) ? value : []) {
        const c = toCandidate(raw);
        if (!c || seen.has(c.uniqueName.toLowerCase())) continue;
        seen.add(c.uniqueName.toLowerCase());
        out.push(c);
        if (out.length >= MAX_IDENTITY_CANDIDATES) break;
      }
      return out;
    } catch {
      return "unavailable";
    }
  }
}
