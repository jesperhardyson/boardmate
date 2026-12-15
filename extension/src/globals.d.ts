// Build-time constants (esbuild `define` in extension/build-config.mjs; Vitest in vitest.config.ts).

/**
 * True only in the hub's build: code that only the hub uses in a module other entries share (ChatPanel's reach cards for
 * comments, artifact links and test suites) is removed from the other entries' bundles (the sidebar's budget). True in tests.
 */
declare const __REACH_CARDS__: boolean;
