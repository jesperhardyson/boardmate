import { isPathRef, type PathRef } from "@boardmate/shared";

type Kind = PathRef["kind"];

/** Which fields in each tool's result are paths. */
function candidates(toolName: string, o: Record<string, unknown>): [Kind, unknown][] {
  const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
  const field = (x: unknown, key: string): unknown =>
    typeof x === "object" && x !== null ? (x as Record<string, unknown>)[key] : undefined;
  switch (toolName) {
    case "list_iterations":
      return list(o.iterations).map((i) => ["iteration", field(i, "path")]);
    case "get_iteration_summary":
      return [["iteration", o.iteration]];
    case "list_areas":
      return list(o.areas).map((a) => ["area", a]);
    case "get_work_item":
      return [
        ["iteration", o.iterationPath],
        ["area", o.areaPath],
      ];
    case "search_work_items":
      return list(o.items).map((h) => ["iteration", field(h, "iteration")]);
    default:
      return [];
  }
}

/** Picks iteration/area paths out of a tool result (JSON string),
 * for clickable paths in the chat. Defensive like extractWorkItemRefs: invalid
 * JSON or unknown shape gives [], invalid/too-long paths are dropped, duplicates
 * (same kind + path) are removed. */
export function extractPathRefs(toolName: string, content: string): PathRef[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const out: PathRef[] = [];
  for (const [kind, path] of candidates(toolName, parsed as Record<string, unknown>)) {
    const ref = { kind, path };
    if (!isPathRef(ref)) continue;
    const key = `${kind}:${ref.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}
