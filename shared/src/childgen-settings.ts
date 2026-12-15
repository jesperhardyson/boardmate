import { MAX_SUGGESTIONS_PER_GENERATION } from "./dto";

// Break down work item: the project's options beyond the type pairs.
// Stored in the same document as the pairs (childgen:<projectId>). Missing or invalid values give the defaults,
// so old documents (only `pairs`) work as before. Separate module without side effects.

export interface GeneratorOptions {
  /** At most this many suggestions per generation (1..MAX_SUGGESTIONS_PER_GENERATION). */
  maxSuggestions: number;
  /** Children get the parent's area and iteration; off = the project's defaults. */
  inheritPaths: boolean;
}

/** The choices in settings; the default is the cap. */
export const MAX_SUGGESTION_CHOICES: readonly number[] = [3, 5, 8, MAX_SUGGESTIONS_PER_GENERATION];

export const DEFAULT_GENERATOR_OPTIONS: GeneratorOptions = {
  maxSuggestions: MAX_SUGGESTIONS_PER_GENERATION,
  inheritPaths: true,
};

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** The options from the document, field by field: an invalid value gives the default. The cap always applies. */
export function checkGeneratorOptions(doc: unknown): GeneratorOptions {
  const d = isRecord(doc) ? doc : {};
  const max = d.maxSuggestions;
  return {
    maxSuggestions:
      typeof max === "number" && Number.isInteger(max) && max >= 1 && max <= MAX_SUGGESTIONS_PER_GENERATION
        ? max
        : DEFAULT_GENERATOR_OPTIONS.maxSuggestions,
    inheritPaths: typeof d.inheritPaths === "boolean" ? d.inheritPaths : DEFAULT_GENERATOR_OPTIONS.inheritPaths,
  };
}
