/** Readable names for known model IDs (lowercase) in the chat's tool row. First match wins. */
const KNOWN: [RegExp, string][] = [
  // More specific IDs before the general ones (gpt-4o-mini before gpt-4o, gpt-4.1-mini before gpt-4.1).
  [/gpt-4o-mini/, "GPT-4o mini"],
  [/gpt-4o/, "GPT-4o"],
  [/gpt-4\.1-mini/, "GPT-4.1 mini"],
  [/gpt-4\.1-nano/, "GPT-4.1 nano"],
  [/gpt-4\.1/, "GPT-4.1"],
  [/claude.*haiku/, "Claude Haiku"],
  [/claude.*sonnet/, "Claude Sonnet"],
  [/claude.*opus/, "Claude Opus"],
];

/** Longest model ID we accept from the `meta` chunk. */
export const MAX_MODEL_ID_LENGTH = 120;

/** Valid model ID: a string that isn't blank (after trim), at most 120 characters. */
export function validModelId(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0 && v.length <= MAX_MODEL_ID_LENGTH;
}

/** Display name: the table's name for known IDs, otherwise the part after the last "/". */
export function modelDisplayName(id: string): string {
  const lower = id.toLowerCase();
  return KNOWN.find(([re]) => re.test(lower))?.[1] ?? id.slice(id.lastIndexOf("/") + 1);
}
