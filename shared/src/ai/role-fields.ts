import type { FieldRole } from "../field-roles";

// Field mapping roles for flows that previously looked for standard fields:
// create (description, acceptance criteria) and Break down. The role gives the
// reference name, null when the type lacks the role (or the admin chose None) and
// undefined when the type's fields could not be read — then the current behavior applies.

export type ResolveRole = (type: string, role: FieldRole) => Promise<string | null | undefined>;

const DEFAULT_DESCRIPTION_FIELD = "System.Description";
// Order = preference. Bug-like types show their content in ReproSteps, not in Description: text written to a field the
// type doesn't show ends up somewhere the user never sees it.
const DESCRIPTION_FIELD_PREFERENCE = ["Microsoft.VSTS.TCM.ReproSteps", DEFAULT_DESCRIPTION_FIELD];

/** The description field from a (possibly unknown) field list. Unknown → System.Description. */
export function pickDescriptionField(present: ReadonlySet<string> | null): string {
  return DESCRIPTION_FIELD_PREFERENCE.find((f) => present?.has(f)) ?? DEFAULT_DESCRIPTION_FIELD;
}

const AC_FIELD = "Microsoft.VSTS.Common.AcceptanceCriteria";

/** The field where a type's descriptive text belongs: repro steps (bug-like) before description. */
export async function descriptionFieldFor(
  type: string,
  resolve: ResolveRole | undefined,
  typeFields: ReadonlySet<string> | null,
): Promise<string> {
  const repro = await resolve?.(type, "repro");
  if (typeof repro === "string") return repro;
  const desc = await resolve?.(type, "description");
  if (typeof desc === "string") return desc;
  if (repro === undefined && desc === undefined) return pickDescriptionField(typeFields);
  return "System.Description";
}

/** The acceptance criteria field; null when the type lacks it. Unknown field list → the standard field (ADO decides). */
export async function acceptanceFieldFor(
  type: string,
  resolve: ResolveRole | undefined,
  typeFields: ReadonlySet<string> | null,
): Promise<string | null> {
  const ac = await resolve?.(type, "acceptance");
  if (ac !== undefined) return ac;
  if (!typeFields) return AC_FIELD;
  return typeFields.has(AC_FIELD) ? AC_FIELD : null;
}
