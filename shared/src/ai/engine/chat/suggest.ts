import type { PersonRef, WorkItemRef } from "@boardmate/shared";
import type { ToolResult } from "./tool-common";

// The chat input's # and @ suggestions, over the chat's own tools, so that access and project scoping are the same as
// in the chat. Runs in the browser.

export const MAX_SUGGESTIONS = 8;
export const MAX_QUERY = 60;

/** The chat's tools (executeTool), bound to the user's token and the project. */
export type ToolExec = (name: string, argumentsJson: string) => Promise<ToolResult>;

/** Nothing could be read, so the list can say so instead of showing no matches. */
export class SuggestionsFailed extends Error {
  constructor() {
    super("couldn't get the suggestions");
    this.name = "SuggestionsFailed";
  }
}

/** The refs, or null when the call failed. */
async function refsOf(run: () => Promise<ToolResult>): Promise<WorkItemRef[] | null> {
  try {
    const result = await run();
    return result.ok ? (result.refs ?? []) : null;
  } catch {
    return null;
  }
}

/**
 * Text: the project's search. Digits: the work item with that id AND the project's search for the digits. Only the
 * current project's work items (owner decision 2026-10-27): get_work_item refuses another project's item, so an exact
 * id from another project is simply not offered. Throws SuggestionsFailed only when every call failed.
 */
export async function findWorkItemSuggestions(q: string, exec: ToolExec): Promise<WorkItemRef[]> {
  if (q.length > MAX_QUERY) return [];
  const search = () => refsOf(() => exec("search_work_items", JSON.stringify(q ? { text: q, top: MAX_SUGGESTIONS } : { top: MAX_SUGGESTIONS })));
  // exact is undefined when no id was looked up.
  const [exact, found] = /^\d{1,9}$/.test(q)
    ? await Promise.all([refsOf(() => exec("get_work_item", JSON.stringify({ id: Number(q) }))), search()])
    : [undefined, await search()];
  if (found === null && !exact) throw new SuggestionsFailed();
  const exactRefs = (exact ?? []).slice(0, 1);
  const ids = new Set(exactRefs.map((r) => r.id));
  return [...exactRefs, ...(found ?? []).filter((r) => !ids.has(r.id))].slice(0, MAX_SUGGESTIONS);
}

function isPerson(x: unknown): x is PersonRef {
  const p = x as Partial<PersonRef> | null;
  return !!p && typeof p.displayName === "string" && typeof p.uniqueName === "string";
}

/** The chat's find_person (the project's assignees first, then ADO's identities), at most 8. Throws SuggestionsFailed on an error or an unknown shape. */
export async function findPeopleSuggestions(q: string, exec: ToolExec): Promise<PersonRef[]> {
  if (q.length > MAX_QUERY) return [];
  let body: { candidates?: unknown };
  try {
    const result = await exec("find_person", JSON.stringify({ query: q }));
    if (!result.ok) throw new SuggestionsFailed();
    body = JSON.parse(result.content) as { candidates?: unknown };
  } catch {
    throw new SuggestionsFailed();
  }
  if (!Array.isArray(body.candidates) || !body.candidates.every(isPerson)) throw new SuggestionsFailed();
  return body.candidates.slice(0, MAX_SUGGESTIONS).map(({ displayName, uniqueName }) => ({ displayName, uniqueName }));
}
