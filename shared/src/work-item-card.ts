import { MAX_TITLE_LENGTH } from "./dto";
import { sanitizedTree, type SafeNode } from "./sanitize-html";

// The work item card in the chat: built by
// the engine from get_work_item and shown by the client only as text and known links.

/** Cap for each of the card's long texts (description, acceptance criteria, repro steps). */
export const MAX_CARD_TEXT = 600;
const MAX_TAGS = 20;
const MAX_TAG = 100;
const MAX_NAME = 128;
const MAX_PATH = 1000;
const MAX_PERSON = 256;
const MAX_DATE = 40;

export const ITEM_CARD_MISSING = ["description", "acceptance", "repro", "assignee", "sprint"] as const;
export type ItemCardMissing = (typeof ITEM_CARD_MISSING)[number];

export interface WorkItemCard {
  id: number;
  title: string;
  type: string;
  state: string;
  iterationPath?: string;
  areaPath?: string;
  /** Display name. */
  assignedTo?: string;
  priority?: number;
  parentId?: number;
  /** ISO time. */
  changedDate?: string;
  tags: string[];
  /** Plain text, at most MAX_CARD_TEXT characters. */
  description?: string;
  descriptionTruncated?: boolean;
  /** Acceptance criteria and repro steps like the description; missing in older saved cards. */
  acceptanceCriteria?: string;
  acceptanceCriteriaTruncated?: boolean;
  reproSteps?: string;
  reproStepsTruncated?: boolean;
  /** Empty fields the type has (the roles decide), in a fixed order. */
  missing: ItemCardMissing[];
}

const BLOCKS = new Set(["p", "ul", "ol", "li", "h3", "h4", "pre"]);

function flatten(nodes: SafeNode[], out: string[]): void {
  for (const n of nodes) {
    if ("text" in n) out.push(n.text);
    else if (n.tag === "br") out.push("\n");
    else {
      if (BLOCKS.has(n.tag)) out.push(n.tag === "li" ? "\n• " : "\n");
      flatten(n.children, out);
      if (BLOCKS.has(n.tag)) out.push("\n");
    }
  }
}

/**
 * The field's HTML (from ADO) → plain text via the shared parsing (sanitizedTree):
 * disallowed tags and scripts disappear, blocks become line breaks. ADO's
 * usual <div> and table rows are first marked as line breaks, since
 * the allowlist does not have them. List items get "• ". Truncated to max characters.
 */
export function htmlToPlainText(html: string, max: number): { text: string; truncated: boolean } {
  const marked = html.replace(/<\/?(?:div|tr|table|h[1-6]|blockquote)\b/gi, "<br>$&");
  const parts: string[] = [];
  flatten(sanitizedTree(marked), parts);
  const text = parts
    .join("")
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .replace(/•\s+/g, "• ")
    .trim();
  return text.length > max ? { text: text.slice(0, max), truncated: true } : { text, truncated: false };
}

const str = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max;
const id = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x > 0;

/** The card from the stream or storage: right shape and caps, only known fields; otherwise null. */
export function checkWorkItemCard(x: unknown): WorkItemCard | null {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (!id(o.id) || !str(o.title, MAX_TITLE_LENGTH) || !str(o.type, MAX_NAME) || !str(o.state, MAX_NAME)) return null;
  if (!Array.isArray(o.tags) || o.tags.length > MAX_TAGS || !o.tags.every((t) => str(t, MAX_TAG))) return null;
  if (!Array.isArray(o.missing) || !o.missing.every((m) => (ITEM_CARD_MISSING as readonly unknown[]).includes(m))) return null;
  const card: WorkItemCard = {
    id: o.id,
    title: o.title,
    type: o.type,
    state: o.state,
    tags: [...(o.tags as string[])],
    missing: [...(o.missing as ItemCardMissing[])],
  };
  const optional: [keyof WorkItemCard, (v: unknown) => boolean][] = [
    ["iterationPath", (v) => str(v, MAX_PATH)],
    ["areaPath", (v) => str(v, MAX_PATH)],
    ["assignedTo", (v) => str(v, MAX_PERSON)],
    ["priority", (v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 100],
    ["parentId", id],
    ["changedDate", (v) => str(v, MAX_DATE)],
    ["description", (v) => str(v, MAX_CARD_TEXT)],
    ["descriptionTruncated", (v) => typeof v === "boolean"],
    ["acceptanceCriteria", (v) => str(v, MAX_CARD_TEXT)],
    ["acceptanceCriteriaTruncated", (v) => typeof v === "boolean"],
    ["reproSteps", (v) => str(v, MAX_CARD_TEXT)],
    ["reproStepsTruncated", (v) => typeof v === "boolean"],
  ];
  for (const [key, ok] of optional) {
    if (o[key] === undefined) continue;
    if (!ok(o[key])) return null;
    (card as unknown as Record<string, unknown>)[key] = o[key];
  }
  return card;
}
