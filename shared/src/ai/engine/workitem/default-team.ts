import { ADO_API_VERSION } from "@boardmate/shared";
import { sweepExpired } from "./user-cache";
import { scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";
import { adoFetch } from "../ado-fetch";

export interface DefaultTeamDeps {
  fetchFn: typeof fetch;
  now?: () => number;
}

const TTL_MS = 30 * 60_000;
/** A 401/403/404 is cached this long (probably a missing scope, e.g. vso.project) — otherwise every message with an iteration path makes the same failing call. */
const NEGATIVE_TTL_MS = 10 * 60_000;
const NEGATIVE_STATUSES = new Set([401, 403, 404]);
const API_VERSION = ADO_API_VERSION;

interface ProjectInfo {
  team: string | null;
  name: string | null;
}

const UNKNOWN: ProjectInfo = { team: null, name: null };

/**
 * The project's default team (name), for the sprint board link in the chat, and the project's
 * name (the chat's project scoping). `GET _apis/projects/{id}` → `defaultTeam.name` and `name`.
 * The response shape is based on ADO's documentation and not live-verified against ADO Server.
 * Successful responses (including "no team") are cached per org, user and project for 30 minutes
 * (scopeKey). 401/403/404 are cached as unknown for 10 minutes, also per
 * org, user and project; 5xx and network errors are not cached (transient).
 */
export class DefaultTeamService {
  private readonly now: () => number;
  /** Key: scopeKey(caller, projectId). Readable for tests (the sweep). */
  readonly cache = new Map<ScopedKey, { expires: number; info: ProjectInfo }>();

  constructor(private readonly deps: DefaultTeamDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Never throws: error → null (the link falls back to a query). */
  async forProject(projectId: string, caller: AdoCaller): Promise<string | null> {
    return (await this.info(projectId, caller)).team;
  }

  /** The project's name from ADO. Never throws: error → null. */
  async projectName(projectId: string, caller: AdoCaller): Promise<string | null> {
    return (await this.info(projectId, caller)).name;
  }

  private async info(projectId: string, caller: AdoCaller): Promise<ProjectInfo> {
    const now = this.now();
    const key = scopeKey(caller, projectId);
    const cached = this.cache.get(key);
    if (cached && cached.expires > now) return cached.info;
    try {
      const res = await adoFetch(
        this.deps.fetchFn,
        `${caller.ado.ado}/_apis/projects/${encodeURIComponent(projectId)}?api-version=${API_VERSION}`,
        { headers: { Authorization: `Bearer ${caller.token}` } },
      );
      if (!res.ok) {
        if (NEGATIVE_STATUSES.has(res.status)) this.remember(key, now, NEGATIVE_TTL_MS, UNKNOWN);
        return UNKNOWN;
      }
      const body = (await res.json()) as { name?: unknown; defaultTeam?: { name?: unknown } } | null;
      const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);
      const info = { team: text(body?.defaultTeam?.name), name: text(body?.name) };
      this.remember(key, now, TTL_MS, info);
      return info;
    } catch {
      return UNKNOWN;
    }
  }

  private remember(key: ScopedKey, now: number, ttl: number, info: ProjectInfo): void {
    sweepExpired(this.cache, now, (e) => e.expires);
    this.cache.set(key, { expires: now + ttl, info });
  }
}
