// Strings of the shared UI parts (ui/SaveBar, ui/Spinner, ui/use-save-action): every entry with a save button or a
// loading state uses them, so they're their own tiny module instead of keys in one entry's string table.
import { tr } from "./en";
export const enUi = {
  "ui.save": "Save",
  "ui.saving": "Saving…",
  "ui.saved": "Saved ✓",
  "ui.saveFailed": "Couldn't save: {error}",
  "ui.unknownError": "Unknown error",
  "ui.loading": "Loading",
} as const;

export type UiStringKey = keyof typeof enUi;

export function t(key: UiStringKey): string {
  return tr("ui", key) ?? enUi[key];
}

export { fill } from "./en";
