import { MAX_CREATE_PATH_LENGTH, MAX_CREATE_TYPE_LENGTH, MAX_FIELD_CHARS, MAX_TITLE_LENGTH, type CreateProposal } from "./dto";

export type CreateProposalCheck = { ok: true; proposal: CreateProposal } | { ok: false; error: string };

/** Optional text: missing/null/empty (after trim) → undefined, otherwise a string ≤ max. */
function optionalText(
  x: unknown,
  name: string,
  max: number,
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (x === undefined || x === null) return { ok: true, value: undefined };
  if (typeof x !== "string") return { ok: false, error: `${name} must be text` };
  const v = x.trim();
  if (v.length > max) return { ok: false, error: `${name} can be at most ${max} characters` };
  return { ok: true, value: v === "" ? undefined : v };
}

/**
 * Validates and normalizes a create suggestion (used both by the chat tool
 * and, again server-side, by /wit/create-work-item; never trust the client).
 * Type and title are required (trimmed, title ≤ MAX_TITLE_LENGTH), parentId is a
 * positive integer, paths are strings ≤ MAX_CREATE_PATH_LENGTH. Only known
 * fields are included in the result.
 */
export function checkCreateProposal(x: unknown): CreateProposalCheck {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return { ok: false, error: "invalid suggestion" };
  const o = x as Record<string, unknown>;
  if (typeof o.type !== "string" || o.type.trim() === "") return { ok: false, error: "type is required" };
  const type = o.type.trim();
  if (type.length > MAX_CREATE_TYPE_LENGTH) return { ok: false, error: "the type name is too long" };
  if (typeof o.title !== "string" || o.title.trim() === "") return { ok: false, error: "title is required" };
  const title = o.title.trim();
  if (title.length > MAX_TITLE_LENGTH) {
    return { ok: false, error: `the title can be at most ${MAX_TITLE_LENGTH} characters` };
  }
  const proposal: CreateProposal = { type, title };

  if (o.parentId !== undefined && o.parentId !== null) {
    if (typeof o.parentId !== "number" || !Number.isSafeInteger(o.parentId) || o.parentId <= 0) {
      return { ok: false, error: "parentId must be a positive integer" };
    }
    proposal.parentId = o.parentId;
  }

  const texts = [
    ["description", "the description", MAX_FIELD_CHARS],
    ["acceptanceCriteria", "the acceptance criteria", MAX_FIELD_CHARS],
    ["iterationPath", "iterationPath", MAX_CREATE_PATH_LENGTH],
    ["areaPath", "areaPath", MAX_CREATE_PATH_LENGTH],
  ] as const;
  for (const [key, name, max] of texts) {
    const r = optionalText(o[key], name, max);
    if (!r.ok) return r;
    if (r.value !== undefined) proposal[key] = r.value;
  }
  // Only a hint for the card: an invalid value is dropped instead of failing the suggestion.
  const unusual = optionalText(o.unusualParentType, "", MAX_CREATE_TYPE_LENGTH);
  if (unusual.ok && unusual.value !== undefined) proposal.unusualParentType = unusual.value;
  return { ok: true, proposal };
}

