import { ADO_API_VERSION } from "@boardmate/shared";
import type { BacklogInfo, BugsBehavior, TypePair } from "@boardmate/shared";
import {
  deriveTypePairs,
  type BacklogConfiguration,
  type BacklogLevel,
  type WorkItemTypeCategory,
} from "./type-pairs";
import { sweepExpired } from "./user-cache";
import { scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";
import { adoFetch } from "../ado-fetch";

export interface TypeDiscoveryDeps {
  fetchFn: typeof fetch;
  now?: () => number;
}

const TTL_MS = 5 * 60_000;
const API_VERSION = ADO_API_VERSION;

/** ADO's levels/categories come either as plain strings or as
 * {name: string} objects depending on the endpoint — normalize to strings. */
function extractNames(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((item) => (typeof item === "string" ? item : (item as { name?: unknown })?.name))
    .filter((n): n is string => typeof n === "string");
}

/**
 * `hiddenBacklogs` contains the levels' ids (the category's reference name, e.g. "Microsoft.EpicCategory"), not the names.
 * The level can also have `isHidden`. The call is made without a team, so ADO answers with the project's default team settings.
 */
function toBacklogLevel(x: unknown, hiddenIds: Set<string>): BacklogLevel {
  const o = (x ?? {}) as { id?: unknown; name?: unknown; workItemTypes?: unknown; isHidden?: unknown; rank?: unknown };
  return {
    name: typeof o.name === "string" ? o.name : "",
    workItemTypes: extractNames(o.workItemTypes),
    hidden: (typeof o.id === "string" && hiddenIds.has(o.id)) || o.isHidden === true,
    ...(typeof o.rank === "number" && Number.isFinite(o.rank) ? { rank: o.rank } : {}),
  };
}

const BUGS_BEHAVIORS: readonly BugsBehavior[] = ["off", "asRequirements", "asTasks"];

/** REST gives the string ("asTasks"), the SDK's enum the number (0 off, 1 as requirements, 2 as tasks). Anything else → undefined. */
function toBugsBehavior(x: unknown): BugsBehavior | undefined {
  if (typeof x === "number") return BUGS_BEHAVIORS[x];
  return BUGS_BEHAVIORS.find((b) => b === x);
}

interface ParsedConfiguration extends BacklogConfiguration {
  bugsBehavior?: BugsBehavior;
}

function toBacklogConfiguration(x: unknown): ParsedConfiguration {
  const o = (x ?? {}) as Record<string, unknown>;
  const hiddenIds = new Set(
    Array.isArray(o.hiddenBacklogs) ? o.hiddenBacklogs.filter((h): h is string => typeof h === "string") : [],
  );
  return {
    portfolioBacklogs: Array.isArray(o.portfolioBacklogs)
      ? o.portfolioBacklogs.map((l) => toBacklogLevel(l, hiddenIds))
      : [],
    requirementBacklog: toBacklogLevel(o.requirementBacklog, hiddenIds),
    taskBacklog: toBacklogLevel(o.taskBacklog, hiddenIds),
    ...(toBugsBehavior(o.bugsBehavior) ? { bugsBehavior: toBugsBehavior(o.bugsBehavior) } : {}),
  };
}

/** Hidden portfolio and requirement levels, bug behavior and the bug types (for the panel's explanation). */
function toBacklogInfo(config: ParsedConfiguration, categories: WorkItemTypeCategory[]): BacklogInfo {
  const hidden = [...config.portfolioBacklogs, config.requirementBacklog]
    .filter((l) => l.hidden && l.workItemTypes.length > 0)
    .map((l) => ({ level: l.name, types: l.workItemTypes }));
  return {
    hidden,
    ...(config.bugsBehavior ? { bugsBehavior: config.bugsBehavior } : {}),
    bugTypes: categories.find((c) => c.referenceName === "Microsoft.BugCategory")?.workItemTypes ?? [],
  };
}

function toCategories(x: unknown): WorkItemTypeCategory[] {
  const o = (x ?? {}) as { value?: unknown };
  if (!Array.isArray(o.value)) return [];
  return o.value.map((c) => {
    const co = (c ?? {}) as { referenceName?: unknown; workItemTypes?: unknown };
    return {
      referenceName: typeof co.referenceName === "string" ? co.referenceName : "",
      workItemTypes: extractNames(co.workItemTypes),
    };
  });
}

/**
 * Discovers the project's parent/child and tests type pairs via ADO's own
 * backlog/category REST, cached briefly since process definitions change
 * rarely. The exact REST paths/response shapes (`_apis/work/backlogconfiguration`,
 * `_apis/wit/workitemtypecategories`) are not verified against a real
 * ADO Services/Server instance — the same kind of flagged uncertainty as
 * `host.ts`'s `adoOrgBaseUrl` and `AdoToggleReader`. An unexpected response
 * degrades to an empty list, never crashes.
 *
 * The cache is keyed by org, user and project (scopeKey): projectId comes
 * from the client and no ACL check is made, so the first read always goes
 * with the user's own token.
 */
export class TypeDiscoveryService {
  private readonly now: () => number;
  /** Key: scopeKey(caller, projectId). Readable for tests (the sweep). */
  readonly cache = new Map<
    ScopedKey,
    { expires: number; pairs: TypePair[]; typeCategories: Record<string, string>; hiddenTypes: string[]; backlog: BacklogInfo }
  >();

  constructor(private readonly deps: TypeDiscoveryDeps) {
    this.now = deps.now ?? Date.now;
  }

  async discover(projectId: string, caller: AdoCaller): Promise<TypePair[]> {
    return (await this.load(projectId, caller)).pairs;
  }

  /** Type name → the ADO category's reference name (e.g. "Microsoft.RequirementCategory"),
   * from the same cached category response as the type pairs. Custom types in inherited processes get
   * their category from here, so nothing depends on the type name. */
  async typeCategories(projectId: string, caller: AdoCaller): Promise<Record<string, string>> {
    return (await this.load(projectId, caller)).typeCategories;
  }

  /** The types in Microsoft.HiddenCategory (Code Review, Feedback, Shared Steps, Test Plan …), from the same cached
   * response; ADO hides them from its own "new work item" menus. Errors give none. Never throws. */
  async hiddenTypes(projectId: string, caller: AdoCaller): Promise<string[]> {
    try {
      return (await this.load(projectId, caller)).hiddenTypes;
    } catch {
      return [];
    }
  }

  /** Why a type may be missing (hidden levels, bug behavior); null when the ADO responses could not be read. Never throws. */
  async backlogInfo(projectId: string, caller: AdoCaller): Promise<BacklogInfo | null> {
    try {
      const loaded = await this.load(projectId, caller);
      return loaded.failed ? null : loaded.backlog;
    } catch {
      return null;
    }
  }

  /** The type pairs only when both ADO responses could be read; otherwise null (the hierarchy is
   * unknown — the chat's create suggestions then don't warn about an unusual hierarchy). Never throws. */
  async knownPairs(projectId: string, caller: AdoCaller): Promise<TypePair[] | null> {
    try {
      const loaded = await this.load(projectId, caller);
      return loaded.failed ? null : loaded.pairs;
    } catch {
      return null;
    }
  }

  private async load(
    projectId: string,
    caller: AdoCaller,
  ): Promise<{ pairs: TypePair[]; typeCategories: Record<string, string>; hiddenTypes: string[]; backlog: BacklogInfo; failed?: boolean }> {
    const key = scopeKey(caller, projectId);
    const cached = this.cache.get(key);
    const now = this.now();
    if (cached && cached.expires > now) return cached;

    const headers = { Authorization: `Bearer ${caller.token}` };
    let failed = false;
    const markFailed = () => {
      failed = true;
    };

    const [config, categories] = await Promise.all([
      adoFetch(
        this.deps.fetchFn,
        `${caller.ado.ado}/${encodeURIComponent(projectId)}/_apis/work/backlogconfiguration?api-version=${API_VERSION}`,
        { headers },
      )
        .then((r) => (r.ok ? r.json() : (markFailed(), undefined)))
        .then(toBacklogConfiguration)
        .catch(() => {
          markFailed();
          return toBacklogConfiguration(undefined);
        }),
      adoFetch(
        this.deps.fetchFn,
        `${caller.ado.ado}/${encodeURIComponent(projectId)}/_apis/wit/workitemtypecategories?api-version=${API_VERSION}`,
        { headers },
      )
        .then((r) => (r.ok ? r.json() : (markFailed(), undefined)))
        .then(toCategories)
        .catch(() => {
          markFailed();
          return [] as WorkItemTypeCategory[];
        }),
    ]);

    const pairs = deriveTypePairs(config, categories);
    const typeCategories = categoryByType(categories);
    const hiddenTypes = categories.find((c) => c.referenceName === HIDDEN_CATEGORY)?.workItemTypes ?? [];
    const backlog = toBacklogInfo(config, categories);
    // A failed ADO call (401/429/5xx) must never be cached as "no
    // type pairs" — that would silently disable the generator for the whole project
    // for the TTL period because of a transient glitch.
    if (!failed) {
      sweepExpired(this.cache, now, (e) => e.expires);
      this.cache.set(key, { expires: now + TTL_MS, pairs, typeCategories, hiddenTypes, backlog });
    }
    return { pairs, typeCategories, hiddenTypes, backlog, failed };
  }
}

const HIDDEN_CATEGORY = "Microsoft.HiddenCategory";

/** First visible category per type; Microsoft.HiddenCategory does not count. */
function categoryByType(categories: WorkItemTypeCategory[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of categories) {
    if (!c.referenceName || c.referenceName === HIDDEN_CATEGORY) continue;
    for (const t of c.workItemTypes) if (!Object.hasOwn(out, t)) out[t] = c.referenceName;
  }
  return out;
}

/** Intersects discovered with enabled — the one place where "does this pair
 * still apply to the project" is decided, reused by several routes.
 * enabled null = the admin never saved a choice: every discovered pair is on (Break down works out of the box). */
export function resolveEnabledTypePairs(discovered: TypePair[], enabled: TypePair[] | null): TypePair[] {
  if (enabled === null) return discovered;
  const enabledKeys = new Set(enabled.map((p) => JSON.stringify(p)));
  return discovered.filter((p) => enabledKeys.has(JSON.stringify(p)));
}
