export const SEARCH_TOP_CAP = 20;
const TEXT_MAX_LENGTH = 200;
/** Ten years — going further back is pointless and only yields a heavy WIQL query. */
const CHANGED_WITHIN_DAYS_MAX = 3650;

/** Sort order, always descending: "changed" = most recently changed (default),
 * "created" = most recently created. */
export type SearchOrder = "changed" | "created";

export interface SearchFilters {
  text?: string;
  types?: string[];
  states?: string[];
  assignedToMe?: boolean;
  assignedTo?: string;
  // From the model: "current" | "next" | iteration path. tools.ts resolves
  // "current"/"next" to a path before the search service is called.
  iteration?: string;
  areaPath?: string;
  changedWithinDays?: number;
  /** Missing = "changed". Always set after sanitizing. */
  orderBy?: SearchOrder;
  top: number; // always set after sanitizing, 1..SEARCH_TOP_CAP
  /** Word condition for the WIQL free text: "all" (default, AND) or "any" (OR). Set
   * only by the search service's broader attempts — never by the model (sanitizeFilters). */
  textMatch?: "all" | "any";
  /** Internal (never from the model): the field mapping's text fields that the free text also searches. */
  extraTextFields?: string[];
  /** From the model: state categories to exclude ("not done" = Completed + Removed). */
  excludeStateCategories?: ExcludableCategory[];
  /** Internal (never from the model): the state names the excluded categories resolved to. */
  excludeStates?: string[];
  /** Internal: bulk selection for plans always searches with WIQL (project-scoped, counted on raw ids). */
  forceWiql?: true;
  /** Internal (iteration "backlog", chat/backlog-resolve.ts): IterationPath = the exact path, not UNDER. */
  iterationExact?: true;
  /** Internal (iteration "backlog"): children of these types come along with their parents (the task level). */
  childTypes?: string[];
  /** From the model: only work items NOT changed in the last N days ("not touched in 60 days"). */
  notChangedWithinDays?: number;
  /** From the model: what is missing — parent, assignee or sprint (see MissingField). */
  missing?: MissingField[];
  /** From the model (recentlyMine "changed", or "viewed" when My activity can't be read): changed last by the user. */
  changedByMe?: true;
  /** Internal (missing "iteration"): the paths that mean "no sprint" (the team's backlog iteration and the project root). */
  noSprintPaths?: string[];
}

/** "parent" = no parent link, "assignedTo" = no assignee, "iteration" = no sprint (sits on the backlog). */
export type MissingField = "parent" | "assignedTo" | "iteration";
const MISSING: readonly MissingField[] = ["parent", "assignedTo", "iteration"];

export type ExcludableCategory = "Proposed" | "InProgress" | "Resolved" | "Completed" | "Removed";
const EXCLUDABLE: readonly ExcludableCategory[] = ["Proposed", "InProgress", "Resolved", "Completed", "Removed"];

/**
 * The state names (unique, in order) whose category should be excluded, for the
 * given types (missing = all types). The categories come from the project's
 * types, so custom states in inherited processes are counted correctly too.
 */
export function resolveExcludedStates(
  types: string[] | undefined,
  categories: ReadonlyMap<string, Readonly<Record<string, string>>>,
  exclude: readonly ExcludableCategory[],
): string[] {
  const wanted = types?.map((t) => t.toLowerCase());
  const out: string[] = [];
  for (const [type, states] of categories) {
    if (wanted && !wanted.includes(type.toLowerCase())) continue;
    for (const [state, category] of Object.entries(states)) {
      if ((exclude as readonly string[]).includes(category) && !out.includes(state)) out.push(state);
    }
  }
  return out;
}

export interface SearchHit {
  id: number;
  title: string;
  type: string;
  state: string;
  assignedTo: string | null;
  iteration: string;
  snippet: string;
  /** Backlog children (childTypes): the parent in the same hit list. */
  parent?: number;
}

function cleanString(v: unknown, maxLength?: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  if (!t) return undefined;
  return maxLength ? t.slice(0, maxLength) : t;
}

function cleanStringList(v: unknown): string[] | undefined {
  const arr = typeof v === "string" ? [v] : Array.isArray(v) ? v : [];
  const out = arr
    .map((x) => cleanString(x))
    .filter((x): x is string => x !== undefined);
  return out.length > 0 ? out : undefined;
}

// "open" is deliberately NOT here: it is a state word the model should map
// to states, not a filler word.
const GENERIC_SEARCH_WORDS = new Set([
  "backlog", "backlogs", "backlog's",
  "workitem", "workitems", "item", "items",
  "task", "tasks",
  "any", "anything", "some", "something", "all",
  "our", "ours",
  "your", "yours", "there", "is", "are", "exist", "exists",
  "what", "which", "show", "list", "have", "has", "do", "we", "you", "for",
  "in", "about", "on", "the", "a", "an", "of", "that",
]);

/** Removes generic words ("backlog", "items", "our" …) from the search text so that
 * a general question like "is there anything in the backlog" does not search for the
 * word "backlog" literally. Whole words, case-insensitive; words with hyphens
 * or digits (e.g. "backlog-export") are content words and are kept. Empty result →
 * undefined (the search then runs without text). */
export function stripGenericSearchWords(text: string): string | undefined {
  const withoutPhrases = text.replace(/(^|\s)work\s+items?(?=[\s.,;:!?]|$)/gi, "$1");
  const kept = withoutPhrases
    .split(/\s+/)
    .filter((token) => {
      const core = token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").toLowerCase();
      return core !== "" && !GENERIC_SEARCH_WORDS.has(core);
    });
  return kept.length > 0 ? kept.join(" ") : undefined;
}

/** Sanitized defensively: the model's input is unreliable, so we never throw. */
export function sanitizeFilters(raw: Record<string, unknown>): SearchFilters {
  const topNum = typeof raw.top === "number" && Number.isFinite(raw.top) ? Math.floor(raw.top) : SEARCH_TOP_CAP;
  const days = positiveInt(raw.changedWithinDays);
  const notDays = positiveInt(raw.notChangedWithinDays);

  const cleanedText = cleanString(raw.text, TEXT_MAX_LENGTH);

  return {
    text: cleanedText === undefined ? undefined : stripGenericSearchWords(cleanedText),
    types: cleanStringList(raw.types),
    states: cleanStringList(raw.states),
    assignedToMe: raw.assignedToMe === true ? true : undefined,
    assignedTo: cleanString(raw.assignedTo),
    iteration: cleanString(raw.iteration),
    areaPath: cleanString(raw.areaPath),
    changedWithinDays: days >= 1 ? Math.min(days, CHANGED_WITHIN_DAYS_MAX) : undefined,
    // Anything but exactly "created" becomes "changed" (the default order).
    orderBy: raw.orderBy === "created" ? "created" : "changed",
    top: Math.min(Math.max(topNum, 1), SEARCH_TOP_CAP),
    ...excludeCategories(raw.excludeStateCategories),
    ...(notDays >= 1 ? { notChangedWithinDays: Math.min(notDays, CHANGED_WITHIN_DAYS_MAX) } : {}),
    ...missingFields(raw.missing),
    ...(raw.recentlyMine === "changed" || raw.recentlyMine === "viewed" ? { changedByMe: true as const } : {}),
  };
}

function positiveInt(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : 0;
}

function missingFields(raw: unknown): { missing?: MissingField[] } {
  const list = typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : [];
  const out = MISSING.filter((m) => list.includes(m));
  return out.length > 0 ? { missing: out } : {};
}

function excludeCategories(raw: unknown): { excludeStateCategories?: ExcludableCategory[] } {
  if (!Array.isArray(raw)) return {};
  const list = EXCLUDABLE.filter((c) => raw.includes(c));
  return list.length > 0 ? { excludeStateCategories: list } : {};
}
