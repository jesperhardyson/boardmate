// Shared esbuild configuration for the build (build.mjs) and the size budget
// (bundle-size.test.mjs), so the test measures exactly what we ship.

export const ENTRIES = ["workitem", "hub", "settings", "collection", "childgen", "insights", "testquestions", "fieldresult", "menu", "teststeps"];

// Each contribution loads in its own iframe and bundles its own UI
// framework. Preact via preact/compat gives the same API as React at a
// fraction of the size (react-dom alone was ~127 KB minified per iframe).
export const REACT_ALIAS = {
  react: "preact/compat",
  "react-dom": "preact/compat",
  "react-dom/client": "preact/compat/client",
  "react/jsx-runtime": "preact/jsx-runtime",
};

/**
 * One build per entry: shared code splitting across entries splits Preact etc. into
 * many small chunks that are gzipped separately (≈ +3 KB per page) and gives no
 * gain, since an iframe only loads its own entry. With one build per entry
 * the chunks are only the entry's own lazy parts.
 * @param {string} entry
 * @param {{ sourcemap?: boolean }} [opts]
 */
export function esbuildOptions(entry, opts = {}) {
  return {
    entryPoints: { [`${entry}/index`]: `src/${entry}/index.tsx` },
    bundle: true,
    format: "esm",
    splitting: true,
    chunkNames: "chunks/[name]-[hash]",
    outdir: "dist",
    jsx: "automatic",
    jsxImportSource: "preact",
    alias: REACT_ALIAS,
    // __REACH_CARDS__: the chat's reach and insight cards (ChatPanel's intake and render) only in the entries with a chat
    // (the hub and the sidebar); the other entries that share ChatPanel's modules drop that code.
    define: {
      __REACH_CARDS__: String(entry === "hub" || entry === "insights"),
    },
    minify: true,
    // Source maps would otherwise end up in the vsix (~400 KB per entry) — only on request.
    sourcemap: opts.sourcemap ?? false,
  };
}
