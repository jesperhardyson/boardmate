import { MAX_FOCUS_LENGTH } from "@boardmate/shared";
import { FOCUS_PRESETS } from "../i18n/en-childgen";

/** The focus buttons for a child type's ADO category; unknown/missing category → the general set. */
export function focusPresetsFor(categoryRef?: string): string[] {
  const preset =
    categoryRef && categoryRef !== "default" && Object.hasOwn(FOCUS_PRESETS, categoryRef)
      ? FOCUS_PRESETS[categoryRef]
      : FOCUS_PRESETS.default;
  return [...(preset ?? [])];
}

/** Selected chips and the free text as one focus: "Testing, Error handling — free text", cut at the engine's cap. */
export function combineFocus(chips: readonly string[], text: string): string {
  return [chips.join(", "), text.trim()].filter(Boolean).join(" — ").slice(0, MAX_FOCUS_LENGTH);
}

// The similarity rule is shared with the chat's plans (shared/similar.ts).
export { similarChild, SIMILAR_THRESHOLD } from "@boardmate/shared/src/similar";
