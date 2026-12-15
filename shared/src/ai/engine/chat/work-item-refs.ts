import type { WorkItemRef } from "@boardmate/shared";

const TITLE_MAX_LENGTH = 200;

function toRef(v: unknown): WorkItemRef | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "number" || !Number.isSafeInteger(o.id) || o.id <= 0) return null;
  if (typeof o.title !== "string") return null;
  return {
    id: o.id,
    title: o.title.slice(0, TITLE_MAX_LENGTH),
    type: typeof o.type === "string" ? o.type : "",
    state: typeof o.state === "string" ? o.state : "",
  };
}

/** Picks work item metadata out of a tool result (JSON string). Defensive:
 * invalid/truncated JSON (…(truncated)) or unknown shape gives [], never an error.
 * Suggestions (propose_field_update) are not work item references. */
export function extractWorkItemRefs(toolName: string, content: string): WorkItemRef[] {
  if (toolName === "propose_field_update") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const items = (parsed as { items?: unknown }).items;
  if (Array.isArray(items)) {
    return items.map(toRef).filter((r): r is WorkItemRef => r !== null);
  }
  const single = toRef(parsed);
  return single ? [single] : [];
}
