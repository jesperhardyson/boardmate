import { FIELD_PREFIX, FORM_VARIABLE_FIELDS } from "@boardmate/shared";
import type { PromptTemplate } from "./prompt-library";
import type { AdoCaller } from "../auth/caller";

// Test run: the admin has no form, so the work item's values are read by
// the engine with the user's token. Shared by /ai/prompt-preview and /ai/complete
// with inlineTemplate, so that the preview and the model call get the same input.

/** The work item's values with the user's token; null = the work item is not in the project. */
export type ReadItemValues = (args: {
  projectId: string;
  caller: AdoCaller;
  workItemId: number;
  fieldRefs: string[];
}) => Promise<Record<string, string> | null>;

const FIELD_VARIABLE = new Map(Object.entries(FORM_VARIABLE_FIELDS).map(([variable, ref]) => [ref, variable]));

/** The fields that need to be read: the template's `field:<ref>` variables and its targets. */
export function itemFieldRefs(template: PromptTemplate, variables: readonly string[]): string[] {
  return [
    ...variables.filter((v) => v.startsWith(FIELD_PREFIX)).map((v) => v.slice(FIELD_PREFIX.length)),
    ...(template.targets ?? (template.target ? [template.target] : [])),
  ];
}

/** The target field's current value: the form variable for standard fields, otherwise `field:<ref>`. */
export const targetValue = (values: Record<string, string>, ref: string | undefined): string =>
  ref === undefined ? "" : (values[FIELD_VARIABLE.get(ref) ?? FIELD_PREFIX + ref] ?? "");
