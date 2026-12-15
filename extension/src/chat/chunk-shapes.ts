import type { SourceRef } from "@boardmate/shared";

// Shape checks used by both incoming chunks (ChatPanel, loaded directly) and the lazy
// storage (chat-persistence). A small module of its own so the storage can be loaded lazily.

export function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/** Fits a work item card with all fields at their caps (checkWorkItemCard), even three long texts. */
const MAX_ITEM_CHARS = 9000;

/** A card with a valid ID and reasonable size; the rest is checked in the card's chunk. */
export function isItemShape(x: unknown): x is { id: number } {
  if (!isRecord(x)) return false;
  const id = x.id;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 && JSON.stringify(x).length <= MAX_ITEM_CHARS;
}

const MAX_CODE_CARD_CHARS = 100_000;

/** A code card with a valid key and reasonable size; the card's lazy chunk checks the rest (checkCodeCard). */
export function isCodeCardShape(x: unknown): x is { key: string } {
  return isRecord(x) && typeof x.key === "string" && /^k[0-9a-z]{6}$/.test(x.key) && JSON.stringify(x).length <= MAX_CODE_CARD_CHARS;
}

/** A source from the sources chunk or storage: right shape, only known fields.
 * The key has the same shape the markdown renderer recognizes. */
export function parseSource(x: unknown): SourceRef | null {
  if (!isRecord(x)) return null;
  const { key, kind, title, url, detail } = x;
  if (typeof key !== "string" || !/^[\w-]{1,64}$/.test(key)) return null;
  if (kind !== "wiki" && kind !== "repo" && kind !== "msdocs") return null;
  // detail (heading or path, shown as text and clipped in CSS) is optional; a malformed one is dropped.
  return typeof title === "string" && typeof url === "string"
    ? { key, kind, title, url, ...(typeof detail === "string" && { detail }) }
    : null;
}
