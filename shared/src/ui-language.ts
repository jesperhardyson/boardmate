// The organization's language (an administrator picks it on the organization settings page): the UI language and the
// language the AI falls back to when there is no text to follow. Prompts themselves are always English.

export type UiLanguage = "en" | "sv";

/** Anyone with the extension can write the org document: only "sv" is Swedish; anything else, or nothing, is English. */
export function parseUiLanguage(x: unknown): UiLanguage {
  return x === "sv" ? "sv" : "en";
}

/** The phrase in Boardmate's own language rules that names the fallback language (a test keeps every rule saying it). */
export const DEFAULT_TO_ENGLISH = "default to English";

const NAMES: Record<UiLanguage, string> = { en: "English", sv: "Swedish" };

/**
 * Boardmate's own prompt text with the organization's language as the fallback ("default to Swedish"). English returns
 * the text unchanged, so English prompts stay byte-identical. Never apply it to text a user wrote (their templates).
 */
export function withDefaultLanguage(text: string, lang: UiLanguage): string {
  return lang === "en" ? text : text.replaceAll(DEFAULT_TO_ENGLISH, `default to ${NAMES[lang]}`);
}
