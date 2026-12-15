import { ADO_API_VERSION, MAX_PERSON_LENGTH } from "@boardmate/shared";
import { AdoUnavailableError } from "./parent-context";
import { sweepExpired } from "./user-cache";
import { scopeKey, type ScopedKey, type AdoCaller } from "../auth/caller";
import { adoFetch } from "../ado-fetch";

/** A person who is already assigned to some work item in the project. */
export interface PersonCandidate {
  displayName: string;
  /** Email (Services) or DOMAIN\user (Server) — what is written to System.AssignedTo. */
  uniqueName: string;
  /** The identity's id (GUID) when ADO gave one: needed for @mentions in comments (propose_comment). */
  id?: string;
}

const IDENTITY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `{ id }` when `raw` is an identity GUID, otherwise nothing (spread into a candidate). */
export const identityId = (raw: unknown): { id?: string } =>
  typeof raw === "string" && IDENTITY_ID.test(raw) ? { id: raw.toLowerCase() } : {};

const API_VERSION = ADO_API_VERSION;
const TTL_MS = 5 * 60_000;
/** This many of the project's most recently changed assigned work items are read. */
const PEOPLE_TOP = 200;
const MAX_DISPLAY_NAME = 200;

/**
 * Fixed query — no model or user text ever ends up in it.
 * `@project` scopes it to the project in the URL.
 */
export const PEOPLE_WIQL =
  "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] <> '' ORDER BY [System.ChangedDate] DESC";

/**
 * System.AssignedTo → candidate. ADO gives an identity object
 * `{ displayName, uniqueName, id }` (older responses: "Name <unique>"). Anything else → null.
 */
export function parseIdentity(v: unknown): PersonCandidate | null {
  let displayName: unknown;
  let uniqueName: unknown;
  let id: unknown;
  if (typeof v === "string") {
    const m = /^([^<>]*)<([^<>]+)>\s*$/.exec(v);
    if (!m) return null;
    [, displayName, uniqueName] = m;
  } else if (typeof v === "object" && v !== null) {
    ({ displayName, uniqueName, id } = v as { displayName?: unknown; uniqueName?: unknown; id?: unknown });
  }
  if (typeof uniqueName !== "string") return null;
  const unique = uniqueName.trim();
  if (unique === "" || unique.length > MAX_PERSON_LENGTH) return null;
  // One line: the trace turn "Assigned #N to {name}." must stay one line.
  const oneLine = typeof displayName === "string" ? displayName.replace(/\s+/g, " ").trim() : "";
  const name = oneLine !== "" ? oneLine : unique;
  return { displayName: name.slice(0, MAX_DISPLAY_NAME), uniqueName: unique, ...identityId(id) };
}

export interface PeopleFetchArgs {
  adoBaseUrl: string;
  projectId: string;
  token: string;
  fetchFn: typeof fetch;
}

/**
 * The project's people from existing AssignedTo values (vso.work_write, no
 * identity APIs): WIQL on the 200 most recently changed assigned work items, then
 * workitemsbatch with only System.AssignedTo. Unique by uniqueName
 * (case-insensitive), in most-recently-changed order. Non-ok response →
 * AdoUnavailableError; unexpected shape → whatever could be parsed.
 */
export async function fetchProjectPeople(args: PeopleFetchArgs): Promise<PersonCandidate[]> {
  const base = `${args.adoBaseUrl}/${encodeURIComponent(args.projectId)}/_apis/wit`;
  const headers = { Authorization: `Bearer ${args.token}`, "Content-Type": "application/json" };
  const wiql = await adoFetch(args.fetchFn, `${base}/wiql?$top=${PEOPLE_TOP}&api-version=${API_VERSION}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query: PEOPLE_WIQL }),
  });
  if (!wiql.ok) throw new AdoUnavailableError(wiql.status);
  const items = ((await wiql.json()) as { workItems?: unknown } | null)?.workItems;
  const ids = (Array.isArray(items) ? items : [])
    .map((w) => (w as { id?: unknown } | null)?.id)
    .filter((id): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0)
    .slice(0, PEOPLE_TOP);
  if (ids.length === 0) return [];
  const batch = await adoFetch(args.fetchFn, `${base}/workitemsbatch?api-version=${API_VERSION}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ids, fields: ["System.AssignedTo"] }),
  });
  if (!batch.ok) throw new AdoUnavailableError(batch.status);
  const value = ((await batch.json()) as { value?: unknown } | null)?.value;
  const seen = new Set<string>();
  const people: PersonCandidate[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const fields = (item as { fields?: Record<string, unknown> } | null)?.fields;
    const person = parseIdentity(fields?.["System.AssignedTo"]);
    if (!person) continue;
    const key = person.uniqueName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    people.push(person);
  }
  return people;
}

export interface ProjectPeopleDeps {
  fetchFn: typeof fetch;
  now?: () => number;
}

/**
 * The candidate list per org, user and project, cached for 5 minutes: people who
 * already appear on the project's work items. The key is scopeKey (org, user and
 * project) — the list is always fetched the first time with the user's OWN
 * token, so ADO decides whether they may see the project. Errors are not cached.
 */
export class ProjectPeopleService {
  private readonly now: () => number;
  /** Key: scopeKey(caller, projectId). Readable for tests (the sweep). */
  readonly cache = new Map<ScopedKey, { expires: number; people: PersonCandidate[] }>();

  constructor(private readonly deps: ProjectPeopleDeps) {
    this.now = deps.now ?? Date.now;
  }

  async forProject(projectId: string, caller: AdoCaller): Promise<PersonCandidate[]> {
    const now = this.now();
    const key = scopeKey(caller, projectId);
    const cached = this.cache.get(key);
    if (cached && cached.expires > now) return cached.people;
    const people = await fetchProjectPeople({ adoBaseUrl: caller.ado.ado, projectId, token: caller.token, fetchFn: this.deps.fetchFn });
    sweepExpired(this.cache, now, (e) => e.expires);
    this.cache.set(key, { expires: now + TTL_MS, people });
    return people;
  }
}
