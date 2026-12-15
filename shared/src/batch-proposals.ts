import { MAX_CREATE_PATH_LENGTH, MAX_TITLE_LENGTH, type LinkProposal, type MoveProposal, type MoveProposalItem } from "./dto";
import { fieldProposalValue, proposalFieldKind } from "./field-proposals";

// Rules for move and link suggestions, shared by the engine (the tools) and
// the hub (chunk validation + writing on Approve).

/** At most this many work items in a move suggestion. */
export const MAX_MOVE_ITEMS = 25;

/** Link type → ADO's relation name. The relation is added on the source: child = the target
 * becomes the source's child, parent = the target becomes the source's parent. */
export const LINK_RELS = {
  child: "System.LinkTypes.Hierarchy-Forward",
  parent: "System.LinkTypes.Hierarchy-Reverse",
  related: "System.LinkTypes.Related",
} as const;

export type LinkType = keyof typeof LINK_RELS;

const isId = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x > 0;

/** The relation's target id: the last segment of the URL, otherwise null. */
export function relationTargetId(url: unknown): number | null {
  if (typeof url !== "string") return null;
  const m = /\/workItems\/(\d+)$/i.exec(url);
  const id = m ? Number(m[1]) : NaN;
  return isId(id) ? id : null;
}

/** A valid link suggestion (two different ids, known type and action), otherwise null. */
export function checkLinkProposal(x: unknown): LinkProposal | null {
  if (typeof x !== "object" || x === null) return null;
  const { sourceId, targetId, type, action } = x as Record<string, unknown>;
  if (!isId(sourceId) || !isId(targetId) || sourceId === targetId) return null;
  if (typeof type !== "string" || !Object.hasOwn(LINK_RELS, type)) return null;
  if (action !== "add" && action !== "remove") return null;
  return { sourceId, targetId, type: type as LinkType, action };
}

const text = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max;

/**
 * A valid move suggestion, otherwise null: the field is iteration or area,
 * the value a valid path and 1–25 work items (plans' bulk selection: maxItems). Invalid
 * rows and duplicates are dropped; no valid rows → null. Text is always shown as text.
 */
export function checkMoveProposal(x: unknown, maxItems = MAX_MOVE_ITEMS): MoveProposal | null {
  if (typeof x !== "object" || x === null) return null;
  const { field, value, items } = x as Record<string, unknown>;
  if (typeof field !== "string" || proposalFieldKind(field) !== "path" || typeof value !== "string") return null;
  const path = fieldProposalValue(field, "replace", value);
  if (path === null || !Array.isArray(items) || items.length > maxItems) return null;
  const seen = new Set<number>();
  const out: MoveProposalItem[] = [];
  for (const it of items) {
    const o = (typeof it === "object" && it !== null ? it : {}) as Record<string, unknown>;
    if (!isId(o.id) || seen.has(o.id)) continue;
    if (!text(o.title, MAX_TITLE_LENGTH) || !text(o.type, 128) || !text(o.current, MAX_CREATE_PATH_LENGTH)) continue;
    seen.add(o.id);
    out.push({ id: o.id, title: o.title, type: o.type, current: o.current });
  }
  return out.length > 0 ? { field, value: path, items: out } : null;
}
