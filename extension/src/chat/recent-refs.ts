import {
  MAX_RECENT_REF_TITLE_LENGTH,
  MAX_RECENT_REF_TYPE_LENGTH,
  MAX_RECENT_REFS,
  type RecentRef,
  type WorkItemRef,
} from "@boardmate/shared/src/dto";

/** "#<id>" that isn't inside a word or an HTML entity (like markdown.tsx). */
const REF = /(?<![\p{L}\p{N}_&])#(\d{1,9})(?![\p{L}\p{N}_])/gu;

/**
 * The most recently mentioned work items for the conversation notice: #id in the turns (the user's and
 * the assistant's), newest first — latest turn first and, within a turn, last mentioned first.
 * Only work items in the refs map (title required), unique, at most 5. The engine sanitizes again.
 */
export function recentRefs(
  history: readonly { content: string }[],
  refs: ReadonlyMap<number, WorkItemRef>,
): RecentRef[] {
  const out: RecentRef[] = [];
  for (let i = history.length - 1; i >= 0 && out.length < MAX_RECENT_REFS; i--) {
    const ids = [...history[i].content.matchAll(REF)].map((m) => Number(m[1])).reverse();
    for (const id of ids) {
      const ref = refs.get(id);
      if (!ref || ref.title.trim() === "" || out.some((r) => r.id === id)) continue;
      out.push({
        id,
        title: ref.title.slice(0, MAX_RECENT_REF_TITLE_LENGTH),
        type: ref.type.slice(0, MAX_RECENT_REF_TYPE_LENGTH),
      });
      if (out.length >= MAX_RECENT_REFS) break;
    }
  }
  return out;
}
