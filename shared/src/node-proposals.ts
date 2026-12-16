import { MAX_CREATE_PATH_LENGTH, MAX_TITLE_LENGTH, type NodeProposal } from "./dto";

// Suggestion for a new iteration or area. The same check runs in
// the engine's tool, when the card is shown, when the user edits and right
// before writing.
//
// NOT exported from index.ts: imported as
// "@boardmate/shared/src/node-proposals". Via the index (export *) the
// file would otherwise end up in the hub's initial script although only the lazy parts use it.

export type NodeProposalCheck = { ok: true; proposal: NodeProposal } | { ok: false; message: string };

/** ADO's limit for a classification node's name (same as the title). */
export const MAX_NODE_NAME_LENGTH = MAX_TITLE_LENGTH;

/** Characters ADO does not allow in a node's name, and control characters. */
const FORBIDDEN_NAME = /[\\/:*?"<>|#$&%+\u0000-\u001f\u007f]/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A valid calendar date in the form YYYY-MM-DD. */
function isDate(s: string): boolean {
  const m = DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** Missing, null or empty text → undefined; otherwise the text trimmed (or an error). */
function optionalDate(x: unknown, label: string): { ok: true; value?: string } | { ok: false; message: string } {
  if (x === undefined || x === null) return { ok: true };
  if (typeof x !== "string") return { ok: false, message: `${label} must be text (YYYY-MM-DD)` };
  const v = x.trim();
  if (v === "") return { ok: true };
  if (!isDate(v)) return { ok: false, message: `${label} must be a date in the form YYYY-MM-DD` };
  return { ok: true, value: v };
}

/** The new node's full path (parent\name). */
export const nodePath = (p: Pick<NodeProposal, "parentPath" | "name">): string => `${p.parentPath}\\${p.name}`;

/**
 * Validates and normalizes a node suggestion. The name is trimmed, is 1–255 characters,
 * without `\ / : * ? " < > | # $ & % +` and control characters, and not `.` or
 * `..`. The parent path has no empty, `.` or `..` parts. Dates (YYYY-MM-DD) and addToTeam apply only to iterations; either both dates
 * are given or neither, and end date ≥ start date. Only known fields are included.
 */
export function checkNodeProposal(x: unknown): NodeProposalCheck {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return { ok: false, message: "invalid suggestion" };
  const o = x as Record<string, unknown>;
  if (o.kind !== "iteration" && o.kind !== "area") return { ok: false, message: "kind must be 'iteration' or 'area'" };
  const kind = o.kind;
  if (typeof o.parentPath !== "string" || o.parentPath.trim() === "") return { ok: false, message: "parent (parentPath) is required" };
  const parentPath = o.parentPath.trim();
  // "" / "." / ".." segments: the writer turns the path into URL segments, where they would address another node.
  if (parentPath.split("\\").some((seg) => ["", ".", ".."].includes(seg.trim()))) {
    return { ok: false, message: "the parent (parentPath) cannot have empty, . or .. parts" };
  }
  if (typeof o.name !== "string" || o.name.trim() === "") return { ok: false, message: "name is required" };
  const name = o.name.trim();
  if (name.length > MAX_NODE_NAME_LENGTH) return { ok: false, message: `the name can be at most ${MAX_NODE_NAME_LENGTH} characters` };
  if (FORBIDDEN_NAME.test(name)) {
    return { ok: false, message: 'the name cannot contain \\ / : * ? " < > | # $ & % + or control characters' };
  }
  if (name === "." || name === "..") return { ok: false, message: "the name cannot be . or .." };
  if (parentPath.length + 1 + name.length > MAX_CREATE_PATH_LENGTH) {
    return { ok: false, message: `the path is too long (at most ${MAX_CREATE_PATH_LENGTH} characters)` };
  }

  const start = optionalDate(o.startDate, "start date");
  if (!start.ok) return start;
  const finish = optionalDate(o.finishDate, "end date");
  if (!finish.ok) return finish;
  if (o.addToTeam !== undefined && o.addToTeam !== null && typeof o.addToTeam !== "boolean") {
    return { ok: false, message: "addToTeam must be true or false" };
  }
  const addToTeam = o.addToTeam === true;

  const proposal: NodeProposal = { kind, parentPath, name };
  if (kind === "area") {
    if (start.value || finish.value || addToTeam) return { ok: false, message: "dates and addToTeam apply only to iterations" };
    return { ok: true, proposal };
  }
  if (Boolean(start.value) !== Boolean(finish.value)) return { ok: false, message: "give both start date and end date, or neither" };
  if (start.value && finish.value) {
    // YYYY-MM-DD compares correctly as text.
    if (finish.value < start.value) return { ok: false, message: "the end date cannot be before the start date" };
    proposal.startDate = start.value;
    proposal.finishDate = finish.value;
  }
  if (addToTeam) proposal.addToTeam = true;
  return { ok: true, proposal };
}
