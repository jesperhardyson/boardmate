// Picker strings (OptionPicker, the path options). Separate file without the chat
// strings, so the settings pages (the template editor's wiki pages) don't pull them in.
import { tr } from "./en";
export { fill } from "./en";

export const enPicker = {
  "chat.pathDefault": "Project default",
  "picker.groupCurrent": "Current sprint",
  "picker.groupNext": "Next sprint",
  "picker.groupAll": "All",
  "picker.more": "{n} more — type to filter",
  "picker.empty": "No matches",
  "picker.choose": "Select …",
} as const;

export type PickerStringKey = keyof typeof enPicker;

export function t(key: PickerStringKey): string {
  return tr("picker", key) ?? enPicker[key];
}
