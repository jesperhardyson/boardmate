// The standard templates' IDs, in catalog order. The project settings startup script counts the templates in
// the panel header with the list and avoids all the metadata; a test keeps it equal to the catalog
// (`STANDARD_TEMPLATE_META` i shared/src/standard-templates.ts).
export const STANDARD_TEMPLATE_IDS: readonly string[] = [
  "default-description",
  "default-acceptance",
  "default-repro",
  "default-summary",
  "default-title",
  "default-plain-language",
  "default-user-story",
  "default-criteria-scenarios",
  "default-breakdown",
  "default-bug-expected-actual",
  "default-bug-impact",
  "default-task-description",
  "default-task-checklist",
  "default-feature-goal",
  "default-feature-done",
  "default-epic-hypothesis",
  "default-test-case-steps",
];
