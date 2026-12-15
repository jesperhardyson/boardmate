import {
  htmlToPlainText,
  ITEM_CARD_MISSING,
  MAX_CARD_TEXT,
  MAX_TITLE_LENGTH,
  type ItemCardMissing,
  type WorkItemCard,
} from "@boardmate/shared";
import { ROLE_STANDARD_FIELDS, type FieldRole } from "@boardmate/shared/src/field-roles";
import { parentIdOf, type AdoWorkItem, type ToolExecContext } from "./tool-common";
import { settleWithin } from "../settle-within";

/** How long the role lookups may take before the card is built without role entries (the tool reply waits). */
export const ROLE_LOOKUP_TIMEOUT_MS = 1500;

const MAX_NAME = 128;
const MAX_TAGS = 20;
const MAX_TAG = 100;
const TEXT_ROLES = ["description", "acceptance", "repro"] as const satisfies readonly FieldRole[];

/** The field has content: text, or an image (ADO's pasted screenshots have no text). */
const hasContent = (html: string): boolean => /<img\b/i.test(html) || htmlToPlainText(html, 1).text !== "";

const text = (fields: Record<string, unknown>, ref: string | undefined): string => {
  const v = ref ? fields[ref] : undefined;
  return typeof v === "string" ? v : "";
};

/**
 * The work item card from get_work_item's reply, without new ADO calls (the roles are
 * cached). The fields for description, acceptance criteria and repro steps (as text in the card) go via the field mapping,
 * so custom processes work; a role field counts as missing only when the role
 * exists for the type. If the roles can't be read, no entries are guessed.
 */
export async function buildWorkItemCard(
  item: AdoWorkItem,
  ctx: Pick<ToolExecContext, "resolveFieldRole">,
  timeoutMs = ROLE_LOOKUP_TIMEOUT_MS,
): Promise<WorkItemCard> {
  const fields = item.fields ?? {};
  const type = text(fields, "System.WorkItemType").slice(0, MAX_NAME);
  // undefined = unknown (no resolver, error or timeout), null = the type lacks the field.
  // One at a time: the first lookup warms the type's field and mapping cache.
  const lookup = async (): Promise<(string | null | undefined)[]> => {
    const out: (string | null | undefined)[] = [];
    for (const role of TEXT_ROLES) out.push(await ctx.resolveFieldRole!(type, role).catch(() => undefined));
    return out;
  };
  const refs = (ctx.resolveFieldRole ? await settleWithin(lookup(), timeoutMs) : undefined) ?? TEXT_ROLES.map(() => undefined);
  const roleRef = Object.fromEntries(TEXT_ROLES.map((role, i) => [role, refs[i]])) as Record<(typeof TEXT_ROLES)[number], string | null | undefined>;

  // The role's field as plain text; unknown role → the standard field if it has content, type lacks the role → nothing.
  const plain = (role: (typeof TEXT_ROLES)[number]) => {
    const ref = roleRef[role] ?? (roleRef[role] === undefined ? ROLE_STANDARD_FIELDS[role].find((f) => text(fields, f)) : undefined);
    return htmlToPlainText(text(fields, ref ?? undefined), MAX_CARD_TEXT);
  };
  const description = plain("description");
  const acceptance = plain("acceptance");
  const repro = plain("repro");

  const assigned = fields["System.AssignedTo"];
  const assignedTo =
    typeof assigned === "string" ? assigned : typeof assigned === "object" && assigned !== null ? ((assigned as { displayName?: unknown }).displayName ?? "") : "";
  const iterationPath = text(fields, "System.IterationPath");
  const areaPath = text(fields, "System.AreaPath");
  const priority = fields["Microsoft.VSTS.Common.Priority"];
  const parentId = parentIdOf(item);
  const changedDate = text(fields, "System.ChangedDate");

  const empty = new Set<ItemCardMissing>();
  for (const role of TEXT_ROLES) {
    const ref = roleRef[role];
    if (typeof ref === "string" && !hasContent(text(fields, ref))) empty.add(role);
  }
  if (typeof assignedTo !== "string" || assignedTo.trim() === "") empty.add("assignee");
  if (!iterationPath.includes("\\")) empty.add("sprint");

  const tags = text(fields, "System.Tags")
    .split(";")
    .map((t) => t.trim().slice(0, MAX_TAG))
    .filter(Boolean)
    .slice(0, MAX_TAGS);

  return {
    id: item.id,
    title: text(fields, "System.Title").slice(0, MAX_TITLE_LENGTH),
    type,
    state: text(fields, "System.State").slice(0, MAX_NAME),
    ...(iterationPath ? { iterationPath: iterationPath.slice(0, 1000) } : {}),
    ...(areaPath ? { areaPath: areaPath.slice(0, 1000) } : {}),
    ...(typeof assignedTo === "string" && assignedTo.trim() ? { assignedTo: assignedTo.slice(0, 256) } : {}),
    ...(typeof priority === "number" && Number.isInteger(priority) && priority >= 0 && priority < 100 ? { priority } : {}),
    ...(parentId !== null ? { parentId } : {}),
    ...(changedDate ? { changedDate: changedDate.slice(0, 40) } : {}),
    tags,
    ...(description.text ? { description: description.text, descriptionTruncated: description.truncated } : {}),
    ...(acceptance.text ? { acceptanceCriteria: acceptance.text, acceptanceCriteriaTruncated: acceptance.truncated } : {}),
    ...(repro.text ? { reproSteps: repro.text, reproStepsTruncated: repro.truncated } : {}),
    missing: ITEM_CARD_MISSING.filter((m) => empty.has(m)),
  };
}
