// Shared strings (AI labeling, preview, field buttons, errors). Each
// entry imports only its own strings: the chat uses en-chat.ts and
// the child generator en-childgen.ts — an object's keys aren't tree-shaken.
export const en = {
  "ai.disclaimer":
    "This content is AI-generated and may contain errors. You're responsible for " +
    "verifying that the information is correct before you use it.",
  "preview.approve": "Apply",
  "error.generic": "Something went wrong. Try again.",
} as const;

/** Only the form's and the child generator's strings — kept out of `en` so that
 * the hub (which only takes `en` via en-chat.ts) doesn't carry them (bundle budget). */
export const enForm = {
  "ai.badge": "AI-generated",
  "preview.cancel": "Cancel",
  "preview.incomplete": "The response is incomplete (interrupted).",
  "writing.empty": "The field is empty — use writing mode to describe what you want to create.",
  // The field panel's badge — same text and tooltip as the chat's context pill (en-chat.ts).
  "context.active": "Project context on",
  "context.activeTitle": "Answers follow the project's instructions on the Project context tab.",
} as const;

/** The page's translation of a string (i18n/language.ts sets it before the first render); undefined: use the English. */
export const tr = (fileId: string, key: string): string | undefined => globalThis.__bmStrings?.[fileId]?.[key];

export type StringKey = keyof typeof en | keyof typeof enForm;

export function t(key: StringKey): string {
  return tr("base", key) ?? (key in en ? en[key as keyof typeof en] : enForm[key as keyof typeof enForm]);
}

/** Fills {key} in a template. Values are inserted verbatim (function replacement:
 * "$&" in, for example, a tag is never read as a replacement pattern). */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}
