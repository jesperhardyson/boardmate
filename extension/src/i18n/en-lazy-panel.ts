// The lazy panel's own strings: lazyPanel is in the work item panel's initial script, which must not carry all of
// en-settings.ts (the 30 KB cap). en-settings.ts's t() falls back to these, so its keys stay the same.
import { tr } from "./en";

export const enLazyPanel = {
  "panel.loading": "Loading …",
  "panel.loadFailed": "Couldn't load this section.",
  "panel.reload": "Reload page",
} as const;

export type LazyPanelStringKey = keyof typeof enLazyPanel;

export function t(key: LazyPanelStringKey): string {
  return tr("lazy-panel", key) ?? enLazyPanel[key];
}
