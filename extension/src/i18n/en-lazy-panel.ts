// The lazy panel's own strings: lazyPanel is in the work item panel's initial script, which must not carry all of
// en-settings.ts (the 30 KB cap). en-settings.ts spreads these in, so its keys stay the same.

export const LAZY_PANEL = {
  "panel.loading": "Loading …",
  "panel.loadFailed": "Couldn't load this section.",
  "panel.reload": "Reload page",
} as const;
