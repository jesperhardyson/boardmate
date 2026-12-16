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

// The markdown renderer's fences (markdown.tsx uses these): an opening fence may have an info string (```ts) but no
// more backticks; a closing fence is only ``` (possibly surrounded by whitespace).
export const FENCE_OPEN = /^[ \t]*```[^`]*$/;
export const FENCE_CLOSE = /^[ \t]*```[ \t]*$/;

/** The text without its fenced code blocks (an unclosed fence runs to the end): markers there show as code, not chips. */
export function withoutFencedCode(text: string): string {
  if (!text.includes("```")) return text;
  const out: string[] = [];
  let inFence = false;
  for (const line of text.split("\n")) {
    if (inFence) inFence = !FENCE_CLOSE.test(line);
    else if (FENCE_OPEN.test(line)) inFence = true;
    else out.push(line);
  }
  return out.join("\n");
}
