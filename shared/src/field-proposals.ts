import { MAX_CREATE_PATH_LENGTH, MAX_TITLE_LENGTH, type FieldProposalMode } from "./dto";

// Rules for field suggestions shared by the engine (propose_field_update) and
// the hub (chunk validation + writing on Apply): the same rules on both
// sides, so what gets written is what the card showed.

/** How a field is written: html (rich text field), text (title), tags, state,
 * priority, person (assigned to), path (iteration/area). */
export type ProposalFieldKind = "html" | "text" | "tags" | "state" | "priority" | "person" | "path";

const FIELD_KINDS: Record<string, ProposalFieldKind> = {
  "System.Description": "html",
  "Microsoft.VSTS.Common.AcceptanceCriteria": "html",
  "Microsoft.VSTS.TCM.ReproSteps": "html",
  "System.Title": "text",
  "System.Tags": "tags",
  "System.State": "state",
  "Microsoft.VSTS.Common.Priority": "priority",
  "System.AssignedTo": "person",
  "System.IterationPath": "path",
  "System.AreaPath": "path",
};

/** The fields that can be suggested, in the order the prompt and the tool list them. */
export const PROPOSAL_FIELDS = /* @__PURE__ */ Object.keys(FIELD_KINDS);

/** Modes per kind. Everything else is rejected; nothing falls back to replace. */
const KIND_MODES: Record<ProposalFieldKind, readonly FieldProposalMode[]> = {
  html: ["replace", "append"],
  text: ["replace", "append"],
  tags: ["add", "remove"],
  state: ["replace"],
  priority: ["replace"],
  person: ["replace"],
  path: ["replace"],
};

export const MAX_TAG_LENGTH = 100;
export const MAX_STATE_LENGTH = 128;
/** At most this many valid states are included in the card's `allowed`. */
export const MAX_ALLOWED_STATES = 30;
/** Assigned to: uniqueName (email or DOMAIN\user) at most this long. */
export const MAX_PERSON_LENGTH = 256;

export function proposalFieldKind(field: string): ProposalFieldKind | null {
  return Object.hasOwn(FIELD_KINDS, field) ? FIELD_KINDS[field] : null;
}

export type FieldProposalCheck = { ok: true; value: string } | { ok: false; error: string };

/** One line of plain text: whitespace (including line breaks) becomes a single space, trimmed. */
const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/** The value within [1, max] characters as one line, otherwise null. */
const line = (raw: string, max: number): string | null => {
  const v = oneLine(raw);
  return v !== "" && v.length <= max ? v : null;
};

/**
 * The suggestion's normalized value, or null if the field, the mode or the value
 * is not accepted. Title: one line, 1–255 characters (on append the total is checked when
 * writing). Tag: one tag, 1–100 characters, no semicolon. State: 1–128
 * characters (the engine checks against the type's states). Priority: the integer
 * 1–4. Assigned to: uniqueName as one line, ≤ 256 characters, or empty (= remove
 * the assignment; the engine checks against the project's people). Path
 * (iteration/area): one line, 1–400 characters (the engine checks against
 * the project's paths). Without error texts, so the hub (which only needs
 * yes/no) does not bundle them; the engine uses checkFieldProposal.
 */
export function fieldProposalValue(field: string, mode: FieldProposalMode, raw: string): string | null {
  const kind = proposalFieldKind(field);
  if (!kind || !KIND_MODES[kind].includes(mode)) return null;
  switch (kind) {
    case "html":
      return mode === "append" && raw.trim() === "" ? null : raw;
    case "text":
      return line(raw, MAX_TITLE_LENGTH);
    case "tags": {
      const v = line(raw, MAX_TAG_LENGTH);
      return v !== null && !v.includes(";") ? v : null;
    }
    case "state":
      return line(raw, MAX_STATE_LENGTH);
    case "priority":
      return /^[1-4]$/.test(raw.trim()) ? raw.trim() : null;
    case "person": {
      const v = oneLine(raw);
      return v.length <= MAX_PERSON_LENGTH ? v : null;
    }
    case "path":
      return line(raw, MAX_CREATE_PATH_LENGTH);
  }
}

// Plain string literals (no template): otherwise the bundler treats the object as impure
// and includes it in entries that never validate suggestions.
const VALUE_ERRORS: Record<ProposalFieldKind, string> = {
  html: "the addition is empty",
  text: "the title must be 1–255 characters (plain text)",
  tags: "one tag per suggestion: 1–100 characters, no semicolon",
  state: "give the state's name",
  priority: "the priority must be an integer 1–4",
  person: "give the person's uniqueName from find_person (at most 256 characters), or empty to remove the assignment",
  path: "give a full path from list_iterations/list_areas (at most 400 characters)",
};

/** Like fieldProposalValue, with an error text for the model (the engine). */
export function checkFieldProposal(field: string, mode: FieldProposalMode, raw: string): FieldProposalCheck {
  const kind = proposalFieldKind(field);
  if (!kind) return { ok: false, error: "the field is not supported for suggestions" };
  if (!KIND_MODES[kind].includes(mode)) {
    return { ok: false, error: `mode for ${field} must be ${KIND_MODES[kind].map((m) => `'${m}'`).join(" or ")}` };
  }
  const value = fieldProposalValue(field, mode, raw);
  return value !== null ? { ok: true, value } : { ok: false, error: VALUE_ERRORS[kind] };
}

/** Title append: the live title (only trailing whitespace removed, the rest
 * untouched) + a space + the addition as one line. */
export function joinTitle(live: string, addition: string): string {
  const head = live.trimEnd();
  const tail = oneLine(addition);
  return head === "" ? tail : `${head} ${tail}`;
}

/** System.Tags (semicolon-separated) → tags, trimmed, without empty ones. */
export function parseTags(live: string): string[] {
  return live
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

const sameTag = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** New System.Tags value with the tag added, or null if it already exists (case-insensitive). */
export function addTag(live: string, tag: string): string | null {
  const tags = parseTags(live);
  return tags.some((x) => sameTag(x, tag)) ? null : [...tags, tag].join("; ");
}

/** New System.Tags value without the tag, or null if it is missing. Others untouched. */
export function removeTag(live: string, tag: string): string | null {
  const tags = parseTags(live);
  const rest = tags.filter((x) => !sameTag(x, tag));
  return rest.length === tags.length ? null : rest.join("; ");
}
