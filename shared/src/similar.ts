import type { WorkItemRef } from "./dto";

// "Similar to #id": the same rule in "Break down work item" and in the chat's plans.

/** Lowercase words without punctuation. */
function words(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
  );
}

/** Threshold for "similar" (Jaccard on words). */
export const SIMILAR_THRESHOLD = 0.8;

/** The existing child whose title is most similar (Jaccard ≥ 0.8), otherwise undefined. */
export function similarChild(title: string, existing: readonly WorkItemRef[]): WorkItemRef | undefined {
  const a = words(title);
  if (a.size === 0) return undefined;
  let best: { ref: WorkItemRef; score: number } | undefined;
  for (const ref of existing) {
    const b = words(ref.title);
    if (b.size === 0) continue;
    let inter = 0;
    for (const w of a) if (b.has(w)) inter++;
    const score = inter / (a.size + b.size - inter);
    if (score >= SIMILAR_THRESHOLD && (!best || score > best.score)) best = { ref, score };
  }
  return best?.ref;
}
