// The built-in templates' titles by id, in a small module of their own: the usage view shows
// the titles without pulling in the templates' long instructions (default-templates.ts).
export const DEFAULT_TEMPLATE_TITLES = {
  "default-description": "Write description",
  "default-acceptance": "Write acceptance criteria",
  "default-repro": "Write repro steps",
  "default-summary": "Write summary",
  "default-review-ready": "Ready for sprint?",
} as const;
