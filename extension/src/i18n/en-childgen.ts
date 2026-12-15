// Child generator strings. `t` takes both these and the shared keys in en.ts.
import { en, enForm } from "./en";

export { fill } from "./en";

export const enChildgen = {
  "childgen.title": "Break down work item",
  "childgen.subtitle": "Split into tasks or test cases with AI suggestions",
  "childgen.aiBadge": "AI suggestion — review before you create",
  "childgen.noTypePairs": "No breakdowns are turned on for this work item type. A project admin can turn them on in Project settings → Boardmate → Break down work item.",
  "childgen.typeLabel": "Type to generate",
  "childgen.focusLabel": "Focus (optional)",
  "childgen.focusPlaceholder": "For example, \"focus on error handling\"…",
  "childgen.generate": "Generate",
  "childgen.generating": "Generating…",
  "childgen.count": "{n} suggestions · click a title to edit",
  "childgen.selectAll": "Select all",
  "childgen.deselectAll": "Clear selection",
  "childgen.pick": "Select {title}",
  "childgen.titleField": "Title",
  "childgen.descField": "Description",
  "childgen.selected": "{k} of {n} selected",
  // One|several: the type name is the process's own (custom too), so "items" after the count instead of a plural.
  "childgen.createN": "Create 1 {type}|Create {n} {type} items",
  "childgen.confirmCreate": "Creates 1 {type} under this work item. This can't be undone automatically.|Creates {n} {type} items under this work item. This can't be undone automatically.",
  "childgen.confirm": "Create",
  "childgen.created": "Created",
  "childgen.failed": "Failed",
  "childgen.titleTooLong": "One or more selected titles are longer than 255 characters — shorten them before you create.",
  "childgen.unsavedItem": "Save the work item before you generate child items.",
  "childgen.focusChips": "Quick focus options",
  "childgen.similar": "Similar to #{id} {title}",
  "childgen.skeleton": "Generating suggestions…",
  "childgen.steps": "{n} steps",
  "childgen.step": "1 step",
  "childgen.stepsNote": "The steps go into each test case's Steps field; its Description gets the purpose of the test.",
  "childgen.stepNo": "#",
  "childgen.stepAction": "Action",
  "childgen.stepExpected": "Expected result",
} as const;

/** Focus buttons per child type's ADO category (not the type name, so custom types
 * in inherited processes work). "default" applies to an unknown or missing category. */
export const FOCUS_PRESETS: Readonly<Record<string, readonly string[]>> = {
  "Microsoft.RequirementCategory": [
    "User flow",
    "Error handling",
    "UI",
    "Permissions",
    "Performance",
    "Accessibility",
    "Documentation",
  ],
  "Microsoft.TaskCategory": ["Implementation", "Testing", "Code review", "Deployment", "Documentation", "Error handling"],
  "Microsoft.TestCaseCategory": ["Positive cases", "Negative cases", "Boundary values", "Permissions", "Regression", "Accessibility"],
  "Microsoft.BugCategory": ["Reproduction", "Root cause", "Regression test", "Error handling"],
  "Microsoft.FeatureCategory": ["First release (MVP)", "Risks", "Dependencies", "User value", "Follow-up"],
  "Microsoft.EpicCategory": ["First release (MVP)", "Risks", "Dependencies", "User value", "Follow-up"],
  default: ["Error handling", "Testing", "Security", "Accessibility", "Performance", "Documentation"],
};

const all = { ...en, ...enForm, ...enChildgen };

export type ChildgenStringKey = keyof typeof all;

export function t(key: ChildgenStringKey): string {
  return all[key];
}
