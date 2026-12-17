// The organization's language (an administrator picks it on the organization settings page): the UI language and the
// language the AI falls back to when there is no text to follow. Prompts themselves are always English.

export type UiLanguage = "en" | "sv";

/** Anyone with the extension can write the org document: only "sv" is Swedish; anything else, or nothing, is English. */
export function parseUiLanguage(x: unknown): UiLanguage {
  return x === "sv" ? "sv" : "en";
}
