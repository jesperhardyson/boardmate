import { FORM_VARIABLE_FIELDS, isFieldRef } from "@boardmate/shared";
import { fieldTitle } from "../i18n/en-field-names";

/** A field the template editor can show: html (all formats), string (text only)
 * or other (can be read as a variable but not be a target). */
export interface ProjectField {
  refName: string;
  name: string;
  type: "html" | "string" | "other";
  /** Work item types in the project that have the field. Empty = unknown. */
  types: string[];
}

const FIELD_TYPES: readonly string[] = ["html", "string", "other"];

const standardField = (refName: string, type: ProjectField["type"]): ProjectField => ({
  refName,
  name: fieldTitle(refName),
  type,
  types: [],
});

/** The fields the editor shows when the project's fields can't be read (project
 * not turned on, ADO error) and at the organization level. The reference
 * names come from the shared form variables, not a new list. */
export const STANDARD_EDITOR_FIELDS: readonly ProjectField[] = [
  standardField(FORM_VARIABLE_FIELDS.description, "html"),
  standardField(FORM_VARIABLE_FIELDS.acceptance_criteria, "html"),
  standardField(FORM_VARIABLE_FIELDS.repro_steps, "html"),
  standardField(FORM_VARIABLE_FIELDS.title, "string"),
];

function toField(raw: unknown): ProjectField | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  if (typeof f.refName !== "string" || !isFieldRef(f.refName)) return null;
  if (typeof f.name !== "string" || !FIELD_TYPES.includes(f.type as string)) return null;
  const types = Array.isArray(f.types) ? f.types.filter((x): x is string => typeof x === "string") : [];
  return { refName: f.refName, name: f.name, type: f.type as ProjectField["type"], types };
}

/** The editor's fields from an untrusted list (the shared engine's answer). */
export function parseProjectFields(raw: unknown): ProjectField[] {
  return (Array.isArray(raw) ? raw : []).map(toField).filter((f): f is ProjectField => f !== null);
}
