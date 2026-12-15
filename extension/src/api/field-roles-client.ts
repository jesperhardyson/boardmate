import type { FieldRole } from "@boardmate/shared/src/field-roles";

interface RoleSuggestion {
  ref: string;
  source: "standard" | "name" | "admin";
}

/** A row in the Fields tab: the type, its color and per role the current choice, the suggestion and the candidates. */
export interface FieldRoleRow {
  type: string;
  /** The type's color (#rrggbb) when known; checked before use. */
  color?: string;
  /** In ADO's hidden category (Code Review, Feedback, Test Plan …): shown only under "Show all types". */
  hidden?: true;
  roles: Record<FieldRole, { current: RoleSuggestion | null; suggested: RoleSuggestion | null; candidates: { ref: string; name: string }[] }>;
}
