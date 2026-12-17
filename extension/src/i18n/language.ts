import type { UiLanguage } from "@boardmate/shared/src/ui-language";

/** A translation: per file id (en-hub.ts → "hub"), the strings by key. */
export type Translation = Record<string, Record<string, string>>;

/**
 * Sets the page's language before its first render. Swedish loads the entry's translation (a lazy chunk); English
 * loads nothing. A translation that can't be loaded leaves the page in English rather than blocking it.
 * Only entries import this module: lazy code reads `globalThis.__bmLang` itself (a module shared with the startup
 * script would become a chunk of its own).
 */
export async function applyLanguage(lang: UiLanguage, loadSv: () => Promise<{ default: Translation }>): Promise<void> {
  globalThis.__bmLang = lang;
  if (lang !== "sv") return;
  try {
    globalThis.__bmStrings = (await loadSv()).default;
  } catch (e) {
    console.error("Boardmate: couldn't load the translation", e);
  }
}
