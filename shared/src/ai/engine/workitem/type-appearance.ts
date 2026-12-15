import { ADO_API_VERSION } from "@boardmate/shared";
import type { WorkItemTypeAppearance } from "@boardmate/shared";
import { sweepExpired } from "./user-cache";
import { orgKey, scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";
import { adoFetch } from "../ado-fetch";
import { bytesToBase64, concatBytes } from "../../bytes";

export interface TypeAppearanceDeps {
  fetchFn: typeof fetch;
  now?: () => number;
}

const TTL_MS = 30 * 60_000;
/** Short negative cache when workitemtypes returns a definitive 4xx (e.g. missing endpoint on ADO Server). */
const NEGATIVE_TTL_MS = 2 * 60_000;
const API_VERSION = ADO_API_VERSION;
const MAX_ICON_BYTES = 16 * 1024;
const ICON_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const HEX_RE = /^[0-9a-fA-F]{6}$/;

/** ADO gives colors as hex without "#" (sometimes with) — normalize to "#rrggbb", otherwise null. */
function toHexColor(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const raw = x.startsWith("#") ? x.slice(1) : x;
  return HEX_RE.test(raw) ? `#${raw.toLowerCase()}` : null;
}

interface ParsedType {
  name: string;
  color: string | null;
  iconId: string | null;
  states: Record<string, string>;
  /** All state names, regardless of color (to validate state suggestions). */
  stateNames: string[];
  /** State → ADO's state category (known categories only). */
  categories: Record<string, StateCategory>;
}

/** ADO's state categories (`states[].category` in workitemtypes). */
export type StateCategory = "Proposed" | "InProgress" | "Resolved" | "Completed" | "Removed";
const STATE_CATEGORIES = new Set<string>(["Proposed", "InProgress", "Resolved", "Completed", "Removed"]);

function parseTypes(x: unknown): ParsedType[] {
  const value = (x as { value?: unknown } | null)?.value;
  if (!Array.isArray(value)) throw new Error("unexpected workitemtypes response");
  const out: ParsedType[] = [];
  for (const item of value) {
    const o = (item ?? {}) as { name?: unknown; color?: unknown; icon?: unknown; states?: unknown };
    if (typeof o.name !== "string" || o.name === "") continue;
    const iconId = (o.icon as { id?: unknown } | null | undefined)?.id;
    const states: Record<string, string> = {};
    const stateNames: string[] = [];
    const categories: Record<string, StateCategory> = {};
    if (Array.isArray(o.states)) {
      for (const s of o.states) {
        const so = (s ?? {}) as { name?: unknown; color?: unknown; category?: unknown };
        if (typeof so.name !== "string" || so.name === "") continue;
        stateNames.push(so.name);
        if (typeof so.category === "string" && STATE_CATEGORIES.has(so.category)) {
          categories[so.name] = so.category as StateCategory;
        }
        const color = toHexColor(so.color);
        if (color) states[so.name] = color;
      }
    }
    out.push({
      name: o.name,
      color: toHexColor(o.color),
      iconId: typeof iconId === "string" && ICON_ID_RE.test(iconId) ? iconId : null,
      states,
      stateNames,
      categories,
    });
  }
  return out;
}

/** Reads at most `max` bytes; null if the response is larger. */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  return concatBytes(parts);
}

type IconOutcome = { uri: string | null; transient: boolean };

/** 4xx except 401/403 (auth), 408 (timeout) and 429 (throttling) is a definitive
 * answer — the same call gives the same answer next time. 5xx, 408, 429 and network
 * errors are transient. 401/403 also count as transient: they concern the calling
 * user's token/permissions, and the icon cache is shared between users — one
 * user's expired token must not give others "no icon". */
function isDefinitiveClientError(status: number): boolean {
  return (
    status >= 400 && status < 500 && status !== 401 && status !== 403 && status !== 408 && status !== 429
  );
}

/**
 * Fetches the project's work item types with ADO's own icons and colors, so
 * the chat's work item chips look like they do in Azure DevOps (custom types too).
 * The exact response shape of `_apis/wit/workitemtypes` (`color`, `icon.id`,
 * `states[].color`) and `_apis/wit/workItemIcons` is not live-verified
 * against a real ADO Services/Server instance — an unexpected response degrades to
 * fewer fields or `[]`, never crashes.
 *
 * Security: the icon URL is always built here from `caller.ado.ado`. `icon.url` in
 * the response is never followed — otherwise the user's token could be sent to a
 * foreign host. Icon id and color are validated with strict regexes, and only
 * SVG ≤ 16 KB is accepted (as a base64 data URI, rendered as <img> in the client).
 */
export class TypeAppearanceService {
  private readonly now: () => number;
  // Project caches are keyed by scopeKey (org, user and project) and swept of
  // expired entries on every set. The icon cache holds the organization's standard
  // icons (id + color, no project), keyed by orgKey: shared within an org only.
  /** Readable for tests (the sweep). */
  readonly cache = new Map<ScopedKey, { expires: number; list: WorkItemTypeAppearance[] }>();
  private readonly iconCache = new Map<ScopedKey, { expires: number; uri: string | null }>();
  /** User+project → type name → all state names (regardless of color) and
   * state categories, same TTL. */
  private readonly stateNamesCache = new Map<
    ScopedKey,
    { expires: number; byType: Map<string, string[]>; categories: Map<string, Record<string, StateCategory>> }
  >();
  /** User+project whose workitemtypes recently returned a definitive 4xx → expiry time. */
  private readonly typesMissing = new Map<ScopedKey, number>();

  constructor(private readonly deps: TypeAppearanceDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Never throws: error → empty list (the chips fall back). */
  async forProject(projectId: string, caller: AdoCaller): Promise<WorkItemTypeAppearance[]> {
    const now = this.now();
    const key = scopeKey(caller, projectId);
    const cached = this.cache.get(key);
    if (cached && cached.expires > now) return cached.list;
    const missingUntil = this.typesMissing.get(key);
    if (missingUntil !== undefined && missingUntil > now) return [];

    let parsed: ParsedType[];
    try {
      const res = await adoFetch(
        this.deps.fetchFn,
        `${caller.ado.ado}/${encodeURIComponent(projectId)}/_apis/wit/workitemtypes?api-version=${API_VERSION}`,
        { headers: { Authorization: `Bearer ${caller.token}` } },
      );
      if (!res.ok) {
        // Definitive 4xx → short negative cache, so a missing endpoint is not called
        // on every utterance. Transient errors (5xx/408/429) are not cached.
        if (isDefinitiveClientError(res.status)) {
          sweepExpired(this.typesMissing, now, (until) => until);
          this.typesMissing.set(key, now + NEGATIVE_TTL_MS);
        }
        return [];
      }
      this.typesMissing.delete(key);
      parsed = parseTypes(await res.json());
    } catch {
      return [];
    }
    sweepExpired(this.stateNamesCache, now, (e) => e.expires);
    this.stateNamesCache.set(key, {
      expires: now + TTL_MS,
      byType: new Map(parsed.map((t) => [t.name, t.stateNames])),
      categories: new Map(parsed.map((t) => [t.name, t.categories])),
    });

    // Icons are fetched in parallel, once per (icon id, color) even within the same response.
    const pending = new Map<ScopedKey, Promise<IconOutcome>>();
    const iconFor = (iconId: string | null, color: string | null): Promise<IconOutcome> => {
      if (!iconId || !color) return Promise.resolve({ uri: null, transient: false });
      const hex = color.slice(1).toUpperCase();
      const key = orgKey(caller.org, iconId, hex);
      let p = pending.get(key);
      if (!p) {
        p = this.fetchIcon(iconId, hex, key, caller, now);
        pending.set(key, p);
      }
      return p;
    };

    const icons = await Promise.all(parsed.map((t) => iconFor(t.iconId, t.color)));
    const list = parsed.map((t, i) => ({
      name: t.name,
      color: t.color,
      iconDataUri: icons[i]!.uri,
      states: t.states,
    }));
    // A transient icon error (network/5xx) must not lock in "no icon" for the TTL.
    if (!icons.some((o) => o.transient)) {
      sweepExpired(this.cache, now, (e) => e.expires);
      this.cache.set(key, { expires: now + TTL_MS, list });
    }
    return list;
  }

  /** All state names of the type, regardless of color. Never throws: error or
   * unknown type → [] (unknown — the state suggestion is accepted and ADO decides). */
  async stateNames(projectId: string, caller: AdoCaller, type: string): Promise<string[]> {
    return (await this.stateInfo(projectId, caller))?.byType.get(type) ?? [];
  }

  /** Type name → state → category. Never throws: error → null (unknown — the caller
   * falls back, e.g. to a list of common closed state names). */
  async stateCategories(
    projectId: string,
    caller: AdoCaller,
  ): Promise<Map<string, Record<string, StateCategory>> | null> {
    return (await this.stateInfo(projectId, caller))?.categories ?? null;
  }

  private async stateInfo(projectId: string, caller: AdoCaller) {
    const key = scopeKey(caller, projectId);
    let cached = this.stateNamesCache.get(key);
    if (!cached || cached.expires <= this.now()) {
      await this.forProject(projectId, caller);
      cached = this.stateNamesCache.get(key);
    }
    return cached;
  }

  private async fetchIcon(
    iconId: string,
    hex: string,
    key: ScopedKey,
    caller: AdoCaller,
    now: number,
  ): Promise<IconOutcome> {
    const cached = this.iconCache.get(key);
    if (cached && cached.expires > now) return { uri: cached.uri, transient: false };
    try {
      const res = await adoFetch(
        this.deps.fetchFn,
        `${caller.ado.ado}/_apis/wit/workItemIcons/${iconId}?color=${hex}&v=2&api-version=${API_VERSION}`,
        { headers: { Authorization: `Bearer ${caller.token}`, Accept: "image/svg+xml" } },
      );
      if (!res.ok) {
        if (!isDefinitiveClientError(res.status)) return { uri: null, transient: true };
        // Definitive "no icon" (e.g. 404 on ADO Server) — cached with the normal TTL
        // and does not block caching the project's list.
        sweepExpired(this.iconCache, now, (e) => e.expires);
        this.iconCache.set(key, { expires: now + TTL_MS, uri: null });
        return { uri: null, transient: false };
      }
      let uri: string | null = null;
      if ((res.headers.get("content-type") ?? "").toLowerCase().includes("svg")) {
        const bytes = await readCapped(res, MAX_ICON_BYTES);
        if (bytes && bytes.byteLength > 0) {
          uri = `data:image/svg+xml;base64,${bytesToBase64(bytes)}`;
        }
      }
      // Wrong type/too large is a definitive answer — cached as "no icon".
      sweepExpired(this.iconCache, now, (e) => e.expires);
      this.iconCache.set(key, { expires: now + TTL_MS, uri });
      return { uri, transient: false };
    } catch {
      return { uri: null, transient: true };
    }
  }
}
