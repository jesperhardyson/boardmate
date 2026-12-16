import { configDefaults, defineConfig } from "vitest/config";
import { REACT_ALIAS } from "./extension/build-config.mjs";

export default defineConfig({
  // The extension ships with Preact (see extension/build-config.mjs) — the tests
  // run against the same runtime so they verify what is actually loaded in ADO.
  resolve: { alias: REACT_ALIAS },
  // Same define as the build (every chat entry keeps its reach cards in tests).
  define: { __REACH_CARDS__: "true" },
  esbuild: { jsxImportSource: "preact" },
  test: {
    globals: true,
    environment: "node",
    // The product site (site/) has its own package and node:test suite (`npm test` in site/); local git worktrees
    // under .claude/ test themselves.
    exclude: [...configDefaults.exclude, "site/**", ".claude/**"],
    restoreMocks: true,
    unstubGlobals: true,
    environmentMatchGlobs: [["extension/**", "jsdom"]],
  },
});
