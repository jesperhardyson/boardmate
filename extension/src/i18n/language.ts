import type { UiLanguage } from "@boardmate/shared/src/ui-language";
import { getDataStore } from "../host";
import { loadSettings } from "../settings/activation-store";

/**
 * Sets the page's language before its first render. Swedish loads the entry's translation (a lazy chunk that sets
 * `globalThis.__bmStrings` itself); English loads nothing. A translation that can't be loaded leaves the page in
 * English rather than blocking it.
 * No module in that chunk exports anything, on purpose: esbuild ties its export helper to every chunk with an
 * exporting module, and one more such chunk moves the helper out of the startup code into a chunk of its own
 * (≈ +0.12 KB gzip on every page's startup).
 * Only entries import this module: lazy code reads `globalThis.__bmLang` itself (a module shared with the startup
 * script would become a chunk of its own).
 * Before the language is known the page is English: the spinner's label while it loads, and the error when the SDK
 * handshake or the organization document fails (then there is no language to know). The browser's language is not used
 * as a guess: it would be startup code on every page for a moment that lasts until the settings are read.
 */
export async function applyLanguage(lang: UiLanguage, loadSv: () => Promise<unknown>): Promise<void> {
  globalThis.__bmLang = lang;
  if (lang !== "sv") return;
  try {
    await loadSv();
  } catch (e) {
    console.error("Boardmate: couldn't load the translation", e);
  }
}

/**
 * For pages that don't read the settings otherwise (the dialogs, the menu handler): the organization document only.
 * Unreadable reads as English — the language gates nothing, so the page still opens.
 */
export async function applyOrgLanguage(loadSv: () => Promise<unknown>): Promise<void> {
  let lang: UiLanguage = "en";
  try {
    lang = (await loadSettings(await getDataStore(), "")).language ?? "en";
  } catch {
    // English, as the comment above says
  }
  await applyLanguage(lang, loadSv);
}
