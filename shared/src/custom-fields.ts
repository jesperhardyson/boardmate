import { isFieldRef } from "./prompt-templates";

// Custom fields in the chat: the kind
// is decided by the field's ADO type and flags, and the value is checked with the same
// function in the engine (the suggestion) and the client (before writing).
// The reference name is never interpreted (Custom.<GUID> occurs); the display name is shown.

export type CustomFieldKind =
  | "html"
  | "text"
  | "multiline"
  | "pick"
  | "number"
  | "integer"
  | "date"
  | "bool"
  | "person"
  | "path";

export const CUSTOM_FIELD_KINDS: readonly CustomFieldKind[] = [
  "html",
  "text",
  "multiline",
  "pick",
  "number",
  "integer",
  "date",
  "bool",
  "person",
  "path",
];

/** A field on a type, as list_fields and the editor see it. */
export interface FieldInfo {
  refName: string;
  name: string;
  kind: CustomFieldKind | null;
  /** The picklist's allowed values (kind pick). */
  allowed?: string[];
}

export const MAX_TEXT_VALUE = 255;
export const MAX_MULTILINE_VALUE = 32_000;
export const MAX_ALLOWED_VALUES = 50;

export function fieldKindFor(adoType: string, flags: { isPicklist?: boolean; isIdentity?: boolean }): CustomFieldKind | null {
  if (flags.isIdentity) return "person";
  if (flags.isPicklist) return "pick";
  switch (adoType) {
    case "html":
      return "html";
    case "string":
      return "text";
    case "plainText":
      return "multiline";
    case "integer":
      return "integer";
    case "double":
      return "number";
    case "dateTime":
      return "date";
    case "boolean":
      return "bool";
    case "treePath":
      return "path";
    default:
      return null;
  }
}

type ValueCheck = { ok: true; value: string | number | boolean } | { ok: false; error: string };

const TRUE_WORDS = new Set(["true", "yes"]);
const FALSE_WORDS = new Set(["false", "no"]);

/** The value normalized for the field's kind (what gets written), or an error for the model/card. */
export function checkCustomFieldValue(kind: CustomFieldKind, raw: string, allowed?: readonly string[]): ValueCheck {
  const v = raw.trim();
  switch (kind) {
    case "pick": {
      const match = allowed?.find((a) => a.toLowerCase() === v.toLowerCase());
      return match !== undefined ? { ok: true, value: match } : { ok: false, error: `the value "${v.slice(0, 100)}" does not exist. Valid: ${(allowed ?? []).join(", ")}` };
    }
    case "number":
    case "integer": {
      const n = /^-?\d+(?:[.,]\d+)?$/.test(v) ? Number(v.replace(",", ".")) : NaN;
      if (!Number.isFinite(n)) return { ok: false, error: "the value must be a number" };
      if (kind === "integer" && !Number.isInteger(n)) return { ok: false, error: "the value must be an integer" };
      return { ok: true, value: n };
    }
    case "date": {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
      const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
      if (!m || !d || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) {
        return { ok: false, error: "the date must be written as YYYY-MM-DD" };
      }
      return { ok: true, value: d.toISOString() };
    }
    case "bool": {
      const w = v.toLowerCase();
      if (TRUE_WORDS.has(w)) return { ok: true, value: true };
      if (FALSE_WORDS.has(w)) return { ok: true, value: false };
      return { ok: false, error: "the value must be yes or no" };
    }
    case "text":
      if (/[\r\n]/.test(raw)) return { ok: false, error: "the field takes one line of text" };
      if (v.length > MAX_TEXT_VALUE) return { ok: false, error: `at most ${MAX_TEXT_VALUE} characters` };
      return { ok: true, value: v };
    case "multiline":
    case "html":
      if (raw.length > MAX_MULTILINE_VALUE) return { ok: false, error: `at most ${MAX_MULTILINE_VALUE} characters` };
      return { ok: true, value: raw };
    case "person":
    case "path":
      if (!v || v.length > 400) return { ok: false, error: "invalid value" };
      return { ok: true, value: v };
  }
}

/** `field-proposal-v2`: a suggestion for a field that is not one of the standard fields. */
export interface CustomFieldProposal {
  workItemId: number;
  field: string;
  /** The display name (shown in the card; the reference name is never interpreted). */
  fieldName: string;
  kind: CustomFieldKind;
  newValue: string;
  mode: "replace" | "append";
  /** The picklist's allowed values. */
  allowed?: string[];
  /** Set by the card, never by the engine: the work item's revision from the card's read of the current value. The
   * write tests it on `/rev`, so nothing is written if the item changed since the user saw it. */
  rev?: number;
}

const APPENDABLE: ReadonlySet<CustomFieldKind> = new Set(["html", "multiline"]);

/** A valid suggestion (same rules in engine and client), otherwise null. */
export function checkCustomFieldProposal(x: unknown): CustomFieldProposal | null {
  if (typeof x !== "object" || x === null) return null;
  const o = x as Record<string, unknown>;
  const { workItemId, field, fieldName, kind, newValue, mode } = o;
  if (typeof workItemId !== "number" || !Number.isSafeInteger(workItemId) || workItemId <= 0) return null;
  if (typeof field !== "string" || !isFieldRef(field)) return null;
  if (typeof fieldName !== "string" || !fieldName.trim() || fieldName.length > 256) return null;
  if (typeof kind !== "string" || !CUSTOM_FIELD_KINDS.includes(kind as CustomFieldKind)) return null;
  if (typeof newValue !== "string" || (mode !== "replace" && mode !== "append")) return null;
  const k = kind as CustomFieldKind;
  if (mode === "append" && !APPENDABLE.has(k)) return null;
  // Path fields are not suggested (the engine rejects them); such a suggestion from the stream is never shown.
  if (k === "path") return null;
  let allowed: string[] | undefined;
  if (k === "pick") {
    if (!Array.isArray(o.allowed) || o.allowed.length > MAX_ALLOWED_VALUES) return null;
    allowed = o.allowed.filter((a): a is string => typeof a === "string" && a.length <= 256);
  }
  if (!checkCustomFieldValue(k, newValue, allowed).ok) return null;
  const rev = typeof o.rev === "number" && Number.isSafeInteger(o.rev) && o.rev > 0 ? o.rev : undefined;
  return { workItemId, field, fieldName, kind: k, newValue, mode, ...(allowed ? { allowed } : {}), ...(rev !== undefined ? { rev } : {}) };
}
