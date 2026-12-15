const collator = new Intl.Collator("en");

/**
 * Compares display text in English collation order. The engine and the extension both sort with this,
 * so lists (fields, work item types) come out in the same order regardless of the runtime's default locale.
 */
export function compareText(a: string, b: string): number {
  return collator.compare(a, b);
}
