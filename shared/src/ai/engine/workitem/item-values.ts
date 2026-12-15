import { ADO_API_VERSION, FIELD_PREFIX, FORM_VARIABLE_FIELDS, isFieldRef } from "@boardmate/shared";
import { htmlToLines } from "../../html-lines";
import { idsInProject, projectUrl, readJson, type RelatedContextCtx } from "./related-context";

// The test run: the work item's fields as form values, read
// with the user's token. Same existence check as the rest of the context: a
// project-scoped WIQL, since workitemsbatch does not filter by project.

const MAX_EXTRA_FIELDS = 32;

/** Looks like HTML (an HTML field); plain text like "a < b" is left untouched. */
const HTML_TAG = /<\/?[a-z][^<>]*>/i;

function asText(x: unknown): string {
  // HTML fields as plain text, like the form's values (htmlToText in the client).
  if (typeof x === "string") return HTML_TAG.test(x) ? htmlToLines(x) : x;
  if (typeof x === "number" || typeof x === "boolean") return String(x);
  // Person fields: the display name, as in the form.
  if (typeof x === "object" && x !== null && typeof (x as { displayName?: unknown }).displayName === "string") {
    return (x as { displayName: string }).displayName;
  }
  return "";
}

/**
 * The work item's values for the template's variables: all form variables and the
 * `field:<ref>` ones the template uses. null = the work item is not in the project (or
 * the user can't reach it).
 */
export async function fetchItemValues(
  workItemId: number,
  fieldRefs: readonly string[],
  ctx: RelatedContextCtx,
): Promise<Record<string, string> | null> {
  const inProject = await idsInProject([workItemId], ctx);
  if (!inProject.has(workItemId)) return null;
  const extra = [...new Set(fieldRefs.filter(isFieldRef))].slice(0, MAX_EXTRA_FIELDS);
  const fields = [...new Set([...Object.values(FORM_VARIABLE_FIELDS), ...extra])];
  const body = await readJson(ctx, "workitemsbatch", projectUrl(ctx, `workitemsbatch?api-version=${ADO_API_VERSION}`), {
    method: "POST",
    body: JSON.stringify({ ids: [workItemId], fields }),
  });
  const value = (body as { value?: unknown } | null)?.value;
  const item = Array.isArray(value) ? (value[0] as { fields?: Record<string, unknown> } | undefined) : undefined;
  const f = item?.fields ?? {};
  const out: Record<string, string> = {};
  for (const [variable, ref] of Object.entries(FORM_VARIABLE_FIELDS)) out[variable] = asText(f[ref]);
  for (const ref of extra) out[FIELD_PREFIX + ref] = asText(f[ref]);
  return out;
}
