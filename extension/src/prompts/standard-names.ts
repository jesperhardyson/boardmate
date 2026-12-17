import { tr } from "../i18n/en";

/**
 * A standard template's name in the page's language: STANDARD_NAMES.<id>.title|description in the translation
 * (i18n/en-standard-templates.ts), else the template's own English text (shared/src/standard-templates.ts).
 */
export const standardName = (t: { id: string; title: string; description: string }, part: "title" | "description"): string =>
  tr("standard-templates", `STANDARD_NAMES.${t.id}.${part}`) ?? t[part];
