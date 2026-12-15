import { isFieldRef } from "@boardmate/shared";
import { escapeWiqlString } from "../tool-common";
import type { SearchFilters } from "./search-types";

function lit(s: string): string {
  return `'${escapeWiqlString(s)}'`;
}

/** `field` is already in brackets (with an optional `[Source].` prefix). */
function inList(field: string, values: string[]): string {
  return `${field} IN (${values.map(lit).join(", ")})`;
}

const TEXT_FIELDS = ["System.Title", "System.Description", "Microsoft.VSTS.Common.AcceptanceCriteria"];
/** Cap on the number of words in the free-text condition (keeps the WIQL short). */
const MAX_TEXT_WORDS = 8;

/**
 * Cleans free text for CONTAINS WORDS: `"` is removed, leading `*` per word is removed (ADO
 * only supports `*` at the end of a word), whitespace is collapsed. Returns the words, at most 8.
 */
export function containsWordsTerms(text: string): string[] {
  return text
    .replace(/"/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^\*+/, ""))
    .filter((w) => w.length > 0)
    .slice(0, MAX_TEXT_WORDS);
}

/**
 * The free-text condition: all words must be in the same field (AND), any of the fields will do (OR).
 * One word: `([Title] CW 'a' OR [Description] CW 'a' OR …)`.
 */
/** At most this many text fields from the field mapping (keeps the WIQL short). */
const MAX_EXTRA_TEXT_FIELDS = 6;

/** The default fields plus the field mapping's (valid reference names, without duplicates). */
function textFields(extra: readonly string[] | undefined): string[] {
  const out = [...TEXT_FIELDS];
  for (const f of extra ?? []) {
    if (out.length >= TEXT_FIELDS.length + MAX_EXTRA_TEXT_FIELDS) break;
    // The reference name ends up in [ ] in WIQL: only valid names (no ] or spaces).
    if (isFieldRef(f) && !out.some((o) => o.toLowerCase() === f.toLowerCase())) out.push(f);
  }
  return out;
}

function textClause(words: string[], match: "all" | "any" = "all", fields: readonly string[] = TEXT_FIELDS, prefix = ""): string {
  if (match === "any") {
    // Broader attempt: any word in any field.
    return `(${fields.flatMap((field) => words.map((w) => `${prefix}[${field}] CONTAINS WORDS ${lit(w)}`)).join(" OR ")})`;
  }
  const groups = fields.map((field) => {
    const terms = words.map((w) => `${prefix}[${field}] CONTAINS WORDS ${lit(w)}`);
    return terms.length > 1 ? `(${terms.join(" AND ")})` : terms[0]!;
  });
  return `(${groups.join(" OR ")})`;
}

/** Words of at most this many characters are dropped in the broader attempt. */
const SHORT_WORD_MAX = 2;

/**
 * The free text for the WIQL fallback's broader attempt (the words are OR:ed, see textMatch "any"):
 * without words of at most 2 characters. undefined when no word is left, or when
 * the query would be the same (a single word and nothing dropped).
 */
export function broadenedWiqlText(text: string): string | undefined {
  const words = containsWordsTerms(text);
  const kept = words.filter((w) => w.replace(/\*+$/, "").length > SHORT_WORD_MAX);
  if (kept.length === 0) return undefined;
  if (kept.length === 1 && words.length === 1) return undefined;
  return kept.join(" ");
}

/**
 * Builds WIQL for free-text search. The model never writes WIQL itself; all
 * user values go through escapeWiqlString. `top` is handled by the caller via
 * the id list, not in WIQL.
 *
 * `missing: ["parent"]` instead gives a link query with `MODE (DoesNotContain)` on
 * Hierarchy-Reverse: the source work items (all filters on `[Source]`) that do NOT have any
 * parent link. No condition on the target, so a parent in another project counts too.
 * The response has `workItemRelations` (only the source rows); the caller reads the ids from there.
 * Same `$top + 1` and sorting as the flat query, so the cap and moreAvailable apply as usual.
 */
export function buildSearchWiql(f: SearchFilters): string {
  const noParent = f.missing?.includes("parent") === true;
  const src = noParent ? "[Source]." : "";
  const fld = (name: string) => `${src}[${name}]`;
  const where: string[] = [`${fld("System.TeamProject")} = @project`];

  const words = f.text ? containsWordsTerms(f.text) : [];
  if (words.length) where.push(textClause(words, f.textMatch, textFields(f.extraTextFields), src));
  if (f.types?.length) where.push(inList(fld("System.WorkItemType"), f.types));
  if (f.states?.length) where.push(inList(fld("System.State"), f.states));
  if (f.excludeStates?.length) where.push(`${fld("System.State")} NOT IN (${f.excludeStates.map(lit).join(", ")})`);
  if (f.assignedToMe) where.push(`${fld("System.AssignedTo")} = @Me`);
  else if (f.assignedTo) where.push(`${fld("System.AssignedTo")} CONTAINS ${lit(f.assignedTo)}`);
  if (f.changedByMe) where.push(`${fld("System.ChangedBy")} = @Me`);
  if (f.missing?.includes("assignedTo")) where.push(`${fld("System.AssignedTo")} = ''`);
  // "current"/"next" are already resolved to paths by the caller (iteration-resolve);
  // no @CurrentIteration macros — they need team context we do not have.
  if (f.iteration) where.push(`${fld("System.IterationPath")} ${f.iterationExact ? "=" : "UNDER"} ${lit(f.iteration)}`);
  if (f.missing?.includes("iteration")) {
    // Resolved by the caller (the backlog iteration); without paths the filter is never silently dropped.
    if (!f.noSprintPaths?.length) throw new Error("missing iteration without noSprintPaths");
    where.push(inList(fld("System.IterationPath"), f.noSprintPaths));
  }
  if (f.areaPath) where.push(`${fld("System.AreaPath")} UNDER ${lit(f.areaPath)}`);
  if (f.changedWithinDays) where.push(`${fld("System.ChangedDate")} >= @Today - ${Math.floor(f.changedWithinDays)}`);
  if (f.notChangedWithinDays) where.push(`${fld("System.ChangedDate")} < @Today - ${Math.floor(f.notChangedWithinDays)}`);

  const orderField = f.orderBy === "created" ? "System.CreatedDate" : "System.ChangedDate";
  if (noParent) {
    where.push("[System.Links.LinkType] = 'System.LinkTypes.Hierarchy-Reverse'");
    return `SELECT [System.Id] FROM WorkItemLinks WHERE ${where.join(" AND ")} ORDER BY [${orderField}] DESC MODE (DoesNotContain)`;
  }
  return `SELECT [System.Id] FROM WorkItems WHERE ${where.join(" AND ")} ORDER BY [${orderField}] DESC`;
}

/**
 * The children (task level) of the backlog's work items: a link query from the parents' ids (integers only) to children of
 * `childTypes` that do not have an excluded state, in the same project. The response has `workItemRelations`.
 */
export function buildChildrenWiql(parentIds: readonly number[], f: Pick<SearchFilters, "childTypes" | "excludeStates">): string {
  const where = [
    "[Source].[System.TeamProject] = @project",
    `[Source].[System.Id] IN (${parentIds.map((id) => Math.trunc(id)).join(", ")})`,
    "[System.Links.LinkType] = 'System.LinkTypes.Hierarchy-Forward'",
    "[Target].[System.TeamProject] = @project",
    inList("[Target].[System.WorkItemType]", f.childTypes ?? []),
  ];
  if (f.excludeStates?.length) where.push(`[Target].[System.State] NOT IN (${f.excludeStates.map(lit).join(", ")})`);
  return `SELECT [System.Id] FROM WorkItemLinks WHERE ${where.join(" AND ")} MODE (MustContain)`;
}
