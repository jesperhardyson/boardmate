import { AdoUnavailableError } from "../workitem/parent-context";
import { fetchProjectPeople, type PersonCandidate } from "../workitem/project-people";
import { adoFailure, type ToolExecContext, type ToolResult } from "./tool-common";
import { logError } from "@boardmate/shared/src/ai/log-sink";
import { settleWithin } from "../settle-within";
import { MAX_IDENTITY_CANDIDATES } from "../workitem/identity-search";

// find_person and the check of assignment suggestions: candidates from the project's
// existing AssignedTo values (vso.work_write) and search in ADO's identities
// (vso.identity, falling back to the former). The model's text never goes into
// any query — the list is fetched with a fixed WIQL and filtered here.

/** At most this many characters of the query are used. */
export const MAX_PERSON_QUERY = 100;
/** Longest wait for the identity search; after that only the project's people apply (no cache). */
const IDENTITY_TIMEOUT_MS = 1500;
/** At most this many candidates are returned. */
export const MAX_PERSON_CANDIDATES = 5;

/** Letters that NFD does not split into base + diacritic. */
const EXTRA_FOLDS: Readonly<Record<string, string>> = { ø: "o", æ: "ae", œ: "oe", ß: "ss", ł: "l", đ: "d", ð: "d" };

/** Case- and diacritic-insensitive comparison form: "Zoë Müller" → "zoe muller",
 * "Søren" → "soren". Whitespace is collapsed. */
export function foldName(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[øæœßłđð]/g, (c) => EXTRA_FOLDS[c] ?? c)
    .replace(/\s+/g, " ")
    .trim();
}

/** Words in a name or username (space, dot, @, _, -, \). */
const words = (s: string): string[] => s.split(/[\s.@_\\-]+/).filter((w) => w !== "");

/** 0 = exact, 1 = start of a word, 2 = contains, null = no match. */
function score(person: PersonCandidate, q: string): number | null {
  const name = foldName(person.displayName);
  const unique = foldName(person.uniqueName);
  if (name === q || unique === q) return 0;
  if ([...words(name), ...words(unique)].some((w) => w.startsWith(q)) || name.startsWith(q)) return 1;
  if (name.includes(q) || unique.includes(q)) return 2;
  return null;
}

/**
 * The candidates for the query, best first (within the same level: most recently changed first,
 * the list's order). `exact` = exactly ONE exact match — two people with the same
 * name are not unambiguous.
 */
export function rankPeople(people: readonly PersonCandidate[], query: string): { candidates: PersonCandidate[]; exact: boolean } {
  const q = foldName(query);
  // Empty after folding (e.g. only combining characters) would match everyone.
  if (q === "") return { candidates: [], exact: false };
  const scored = people
    .map((person, i) => ({ person, i, s: score(person, q) }))
    .filter((x): x is { person: PersonCandidate; i: number; s: number } => x.s !== null)
    .sort((a, b) => a.s - b.s || a.i - b.i);
  const exactCount = scored.filter((x) => x.s === 0).length;
  return {
    candidates: scored.slice(0, MAX_PERSON_CANDIDATES).map((x) => x.person),
    exact: exactCount === 1,
  };
}

/** The project's people: the cached list if present, otherwise directly (no cache). */
function listPeople(ctx: ToolExecContext): Promise<PersonCandidate[]> {
  return ctx.listPeople
    ? ctx.listPeople()
    : fetchProjectPeople({ adoBaseUrl: ctx.adoBaseUrl, projectId: ctx.projectId, token: ctx.token, fetchFn: ctx.fetchFn });
}

/** The people, or a tool error (permission/unavailable) that the model can explain.
 * The signed-in user is always included (may assign themselves even without earlier work items). */
export async function loadPeople(ctx: ToolExecContext): Promise<PersonCandidate[] | ToolResult> {
  try {
    const people = await listPeople(ctx);
    const me = ctx.currentUser;
    return me && !findCandidate(people, me.uniqueName) ? [...people, me] : people;
  } catch (e) {
    if (e instanceof AdoUnavailableError) return adoFailure(e.status, "the project's people could not be fetched");
    logError("chat.person-tools: people list", e);
    return { ok: false, content: "the project's people could not be fetched right now (temporary error)" };
  }
}

const NO_MATCH_NOTE =
  "no one among the project's assigned people matches — only people already assigned to some work item in " +
  "the project can be suggested right now; ask the user for another name or username";

/** On every hit: the model read "people assigned in the project first" as "must already be an assignee" and asked
 * for confirmation. Anyone find_person returns can be suggested as Assigned To. */
export const ASSIGNABLE_NOTE =
  "each candidate can be assigned (propose_field_update, System.AssignedTo = uniqueName); whether they already have work items does not matter";

/** The result with candidates: the assignable note on a hit, the no-match note otherwise. */
function withNote(found: { candidates: PersonCandidate[]; exact: boolean }, noMatch?: string): string {
  // The identity id (kept for @mentions in seenPeople) is never model text.
  const result = { ...found, candidates: found.candidates.map(({ displayName, uniqueName }) => ({ displayName, uniqueName })) };
  if (result.candidates.length > 0) return JSON.stringify({ ...result, note: ASSIGNABLE_NOTE });
  return JSON.stringify(noMatch ? { ...result, note: noMatch } : result);
}

/** Queries that mean the user themselves ("assign to me"). Compared after foldName. */
const SELF_QUERIES = new Set(["me", "i", "myself", "@me"]);

export async function findPerson(rawQuery: unknown, ctx: ToolExecContext): Promise<ToolResult> {
  if (typeof rawQuery !== "string" || rawQuery.trim() === "") {
    return { ok: false, content: "give a name or username to search for" };
  }
  if (SELF_QUERIES.has(foldName(rawQuery))) {
    const me = ctx.currentUser;
    if (!me) {
      return { ok: false, content: "could not tell who you are in Azure DevOps — ask the user for their name or username" };
    }
    remember(ctx, [me]);
    return { ok: true, content: withNote({ candidates: [me], exact: true }) };
  }
  const query = rawQuery.slice(0, MAX_PERSON_QUERY);
  // The identity search (everyone in the collection, like ADO's Assigned To picker) and
  // the project's people are fetched in parallel; "unavailable" gives only the existing path.
  const [people, identities] = await Promise.all([
    loadPeople(ctx),
    ctx.searchIdentities
      ? settleWithin(ctx.searchIdentities(query), IDENTITY_TIMEOUT_MS).then((r) => r ?? "unavailable")
      : Promise.resolve<"unavailable">("unavailable"),
  ]);
  if (identities === "unavailable" || identities.length === 0) {
    if (!Array.isArray(people)) return people;
    const result = rankPeople(people, query);
    remember(ctx, result.candidates);
    return {
      ok: true,
      content: withNote(result, NO_MATCH_NOTE),
    };
  }
  const result = mergeIdentities(Array.isArray(people) ? rankPeople(people, query).candidates : [], identities, query);
  remember(ctx, result.candidates);
  return { ok: true, content: withNote(result) };
}

/** The project's already-assigned matches first, then other identity matches in ADO's order. */
function mergeIdentities(
  assigned: readonly PersonCandidate[],
  identities: readonly PersonCandidate[],
  query: string,
): { candidates: PersonCandidate[]; exact: boolean } {
  const byKey = new Map<string, PersonCandidate>();
  for (const person of [...assigned, ...identities]) {
    const key = person.uniqueName.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, person);
  }
  const candidates = [...byKey.values()].slice(0, MAX_IDENTITY_CANDIDATES);
  const q = foldName(query);
  const exactCount = candidates.filter((p) => foldName(p.displayName) === q || foldName(p.uniqueName) === q).length;
  return { candidates, exact: exactCount === 1 };
}

/** Remember returned people: an assignment suggestion in the turn may pick among them. */
function remember(ctx: ToolExecContext, people: readonly PersonCandidate[]): void {
  for (const person of people) ctx.seenPeople?.set(person.uniqueName.toLowerCase(), person);
}

/** The person that find_person returned in this turn (uniqueName, case-insensitive), otherwise null. */
export function findSeenPerson(ctx: ToolExecContext, uniqueName: string): PersonCandidate | null {
  return ctx.seenPeople?.get(uniqueName.toLowerCase()) ?? null;
}

/** The candidate whose uniqueName is the value (case-insensitive), otherwise null. */
export function findCandidate(people: readonly PersonCandidate[], uniqueName: string): PersonCandidate | null {
  const wanted = uniqueName.toLowerCase();
  return people.find((p) => p.uniqueName.toLowerCase() === wanted) ?? null;
}
