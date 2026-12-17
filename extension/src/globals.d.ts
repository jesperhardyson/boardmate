// Build-time constants (esbuild `define` in extension/build-config.mjs; Vitest in vitest.config.ts).

/**
 * True only in the hub's build: code that only the hub uses in a module other entries share (ChatPanel's reach cards for
 * comments, artifact links and test suites) is removed from the other entries' bundles (the sidebar's budget). True in tests.
 */
declare const __REACH_CARDS__: boolean;

// The organization's language and its translation, set once per page before the first render: the language by
// i18n/language.ts, the strings by the translation files themselves (each adds its own table when its chunk runs).
// Globals, not a module: a module that both an entry's startup script and its lazy chunks import becomes a chunk of its
// own (bundle budget). The outer key is the file id (en-hub.ts → "hub", en.ts → "base"), the inner one the string's key.
// eslint-disable-next-line no-var
declare var __bmStrings: Record<string, Readonly<Record<string, string>>> | undefined;
// eslint-disable-next-line no-var
declare var __bmLang: "en" | "sv" | undefined;
