// The card for custom fields (field-proposal-v2). Separate file so the strings ship
// with the lazy chunk. `t` also takes the chat and shared keys.
import { tr } from "./en";
import { t as chatT, type ChatStringKey } from "./en-chat-lazy";

export { fill } from "./en";

export const enCustom = {
  "custom.title": "Suggestion: Change {field} on #{id}",
  "custom.appendTitle": "Suggestion: Append to {field} on #{id}",
  "custom.valueLabel": "New value",
  "custom.approve": "Apply",
  "custom.reject": "Discard",
  "custom.saving": "Saving…",
  "custom.saved": "✓ Saved",
  "custom.yes": "yes",
  "custom.no": "no",
  // The trace turn (recognized by the engine's history-window.ts; trace-templates.test.ts).
  "custom.traceChanged": "Changed the field {field} on #{id} to {value}.",
} as const;

export type CustomStringKey = keyof typeof enCustom;

export function t(key: CustomStringKey | ChatStringKey): string {
  return Object.hasOwn(enCustom, key) ? (tr("custom", key) ?? enCustom[key as CustomStringKey]) : chatT(key as ChatStringKey);
}
