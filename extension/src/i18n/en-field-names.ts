// Field display names. A module of its own so both the chat (en-chat.ts) and
// the field panel can use them without the field panel carrying the chat strings.
import { tr } from "./en";

/** Display names of the suggestion fields per reference name: [heading, in-sentence form]
 * ("Description", "the description"). One table for cards, traces and errors. */
export const FIELD_NAMES: Readonly<Record<string, readonly [string, string]>> = {
  "System.Description": ["Description", "the description"],
  "Microsoft.VSTS.Common.AcceptanceCriteria": ["Acceptance criteria", "the acceptance criteria"],
  "Microsoft.VSTS.TCM.ReproSteps": ["Repro steps", "the repro steps"],
  "System.Title": ["Title", "the title"],
  "System.Tags": ["Tags", "the tags"],
  "System.State": ["State", "the state"],
  "Microsoft.VSTS.Common.Priority": ["Priority", "the priority"],
  "System.AssignedTo": ["Assigned to", "the assignment"],
  "System.IterationPath": ["Iteration", "the iteration"],
  "System.AreaPath": ["Area", "the area"],
};

/** Does the field have a known display name? */
export const hasFieldName = (field: string): boolean => Object.hasOwn(FIELD_NAMES, field);

const fieldName = (field: string, i: 0 | 1): string =>
  Object.hasOwn(FIELD_NAMES, field) ? (tr("field-names", `FIELD_NAMES.${field}.${i}`) ?? FIELD_NAMES[field]![i]) : field;

/** The field's name as a heading ("Description", "Title"); unknown field → the reference name. */
export const fieldTitle = (field: string): string => fieldName(field, 0);

/** The field's name in a sentence ("the description"); unknown field → the reference name. */
export const fieldLabel = (field: string): string => fieldName(field, 1);
