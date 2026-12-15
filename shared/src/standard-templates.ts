import type { Feature } from "./dto";
import type { FixedVariable, TemplateFormat } from "./prompt-templates";
import { DEFAULT_TEMPLATE_TITLES } from "./default-template-titles";

// The built-in templates' metadata:
// everything except instruction and example, so the field panel's startup script can show and run
// the templates without pulling in the long texts. The instructions live in
// default-templates.ts, and the engine always takes them from there (never from the request).

/** ADO's categories the built-in templates can apply to. The type's category is looked up at runtime. */
export const STANDARD_CATEGORIES = [
  "Microsoft.RequirementCategory",
  "Microsoft.BugCategory",
  "Microsoft.TaskCategory",
  "Microsoft.FeatureCategory",
  "Microsoft.EpicCategory",
  "Microsoft.TestCaseCategory",
] as const;
export type StandardCategory = (typeof STANDARD_CATEGORIES)[number];

export interface StandardTemplateMeta {
  id: string;
  /** The feature the template belongs to. */
  feature: Feature;
  title: string;
  description: string;
  format: TemplateFormat;
  /** The field the template writes to: a role's standard field (goes through the field mapping) or a fixed field.
   * Missing for templates that only show text. */
  target?: string;
  /** Tried when `target` does not exist on the type (e.g. repro steps, otherwise description). */
  fallbackTarget?: string;
  /** The categories the template applies to; missing = all types. */
  categories?: readonly StandardCategory[];
  /** The variables the instruction and the example use (a test keeps them in sync). */
  variables: readonly FixedVariable[];
}

const DESCRIPTION = "System.Description";
const ACCEPTANCE = "Microsoft.VSTS.Common.AcceptanceCriteria";
const REPRO = "Microsoft.VSTS.TCM.ReproSteps";

/** The catalog in display order. The generic templates come first: Insights "Write suggestion"
 * picks the first template for a role. */
export const STANDARD_TEMPLATE_META: readonly StandardTemplateMeta[] = [
  {
    id: "default-description",
    feature: "description",
    title: DEFAULT_TEMPLATE_TITLES["default-description"],
    description: "Writes a complete description from the field's current content.",
    format: "formatted",
    target: DESCRIPTION,
    variables: ["title", "type", "description", "parent"],
  },
  {
    id: "default-acceptance",
    feature: "acceptance",
    title: DEFAULT_TEMPLATE_TITLES["default-acceptance"],
    description: "Writes testable acceptance criteria, with edge cases, from the description.",
    format: "list",
    target: ACCEPTANCE,
    variables: ["title", "description", "acceptance_criteria"],
  },
  {
    id: "default-repro",
    feature: "repro",
    title: DEFAULT_TEMPLATE_TITLES["default-repro"],
    description: "Writes numbered repro steps with preconditions and the expected and actual result.",
    format: "formatted",
    target: REPRO,
    variables: ["title", "description", "repro_steps", "comments"],
  },
  {
    id: "default-summary",
    feature: "summary",
    title: DEFAULT_TEMPLATE_TITLES["default-summary"],
    description: "Summarizes the work item briefly for a non-technical reader.",
    format: "text",
    variables: ["title", "description", "comments"],
  },
  {
    id: "default-title",
    feature: "writing-mode",
    title: "Improve the title",
    description: "Suggests a short, concrete title that reads well in a list.",
    format: "text",
    target: "System.Title",
    variables: ["title", "type", "description"],
  },
  {
    id: "default-plain-language",
    feature: "summary",
    title: "Rewrite for a non-technical reader",
    description: "Explains the work item in everyday words, without changing the meaning.",
    format: "text",
    variables: ["title", "type", "description", "acceptance_criteria"],
  },
  {
    id: "default-user-story",
    feature: "description",
    title: "Write user story",
    description: "Writes a user story (\"As a … I want … so that …\") with a short context.",
    format: "formatted",
    target: DESCRIPTION,
    categories: ["Microsoft.RequirementCategory"],
    variables: ["title", "description", "acceptance_criteria", "parent"],
  },
  {
    id: "default-criteria-scenarios",
    feature: "acceptance",
    title: "Acceptance criteria as scenarios",
    description: "Writes named scenarios with Given, When and Then on separate lines.",
    format: "formatted",
    target: ACCEPTANCE,
    categories: ["Microsoft.RequirementCategory"],
    variables: ["title", "description", "acceptance_criteria"],
  },
  {
    id: "default-breakdown",
    feature: "summary",
    title: "Suggested breakdown",
    description: "Suggests how a requirement that is too large can be split into smaller parts. Writes nothing.",
    format: "text",
    categories: ["Microsoft.RequirementCategory"],
    variables: ["title", "description", "acceptance_criteria", "children"],
  },
  {
    id: "default-bug-expected-actual",
    feature: "repro",
    title: "Expected vs. actual result",
    description: "Compares what is expected with what actually happens, with the observations verbatim.",
    format: "formatted",
    target: REPRO,
    fallbackTarget: DESCRIPTION,
    categories: ["Microsoft.BugCategory"],
    variables: ["title", "description", "field", "comments"],
  },
  {
    id: "default-bug-impact",
    feature: "summary",
    title: "Impact and severity",
    description: "Describes who is affected and how, with a justified severity. Writes nothing.",
    format: "text",
    categories: ["Microsoft.BugCategory"],
    variables: ["title", "description", "repro_steps", "comments"],
  },
  {
    id: "default-task-description",
    feature: "description",
    title: "Clear task description",
    description: "Writes what needs to be done and when the task is done.",
    format: "formatted",
    target: DESCRIPTION,
    categories: ["Microsoft.TaskCategory"],
    variables: ["title", "description", "parent"],
  },
  {
    id: "default-task-checklist",
    feature: "description",
    title: "Checklist with sub-steps",
    description: "Keeps the description and adds sub-steps to check off.",
    format: "formatted",
    target: DESCRIPTION,
    categories: ["Microsoft.TaskCategory"],
    variables: ["title", "description", "parent"],
  },
  {
    id: "default-feature-goal",
    feature: "description",
    title: "Goal and scope",
    description: "Writes the goal and what's in and out of scope.",
    format: "formatted",
    target: DESCRIPTION,
    categories: ["Microsoft.FeatureCategory"],
    variables: ["title", "description", "parent", "children"],
  },
  {
    id: "default-feature-done",
    feature: "acceptance",
    title: "Criteria for when the feature is done",
    description: "Writes checkable criteria for when the feature is done.",
    format: "list",
    target: ACCEPTANCE,
    categories: ["Microsoft.FeatureCategory"],
    variables: ["title", "description", "acceptance_criteria", "children"],
  },
  {
    id: "default-epic-hypothesis",
    feature: "description",
    title: "Hypothesis and value",
    description: "Writes the problem, the audience, the expected outcome and how it is measured.",
    format: "formatted",
    target: DESCRIPTION,
    categories: ["Microsoft.EpicCategory"],
    variables: ["title", "description", "children"],
  },
  {
    id: "default-test-case-steps",
    feature: "description",
    title: "Write test purpose",
    description: "Writes the test case's purpose and preconditions; the steps go into Steps.",
    format: "formatted",
    target: DESCRIPTION,
    categories: ["Microsoft.TestCaseCategory"],
    variables: ["title", "description", "parent"],
  },
];

/** Does the template apply to the type with the category? Templates without categories apply to all types; an unknown category
 * (read error, type without a category) gives only those. */
export function standardAppliesToCategory(t: { categories?: readonly string[] }, category: string | null | undefined): boolean {
  if (!t.categories || t.categories.length === 0) return true;
  return !!category && t.categories.includes(category);
}
