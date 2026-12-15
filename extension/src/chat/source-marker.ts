/** "[source:<key>]" in an answer: case-insensitive, an optional space after the colon ("[Source: s1…]"). The one
 * pattern the markdown renderer, the source chips and the chat's storage all use (build a RegExp with the flags
 * each needs). Keys are compared in lowercase. */
export const SOURCE_MARKER = String.raw`\[source: ?([\w-]{1,64})\]`;

/** The source keys (lowercase) that the texts mark. */
export function markedSourceKeys(texts: Iterable<string>): Set<string> {
  const keys = new Set<string>();
  const re = new RegExp(SOURCE_MARKER, "gi");
  for (const text of texts) for (const m of text.matchAll(re)) keys.add(m[1]!.toLowerCase());
  return keys;
}
