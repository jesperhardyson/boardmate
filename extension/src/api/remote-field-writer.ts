import { checkCustomFieldProposal, checkCustomFieldValue, type CustomFieldProposal } from "@boardmate/shared/src/custom-fields";
import { ADO_API_VERSION } from "@boardmate/shared";
import { markdownToHtml } from "@boardmate/shared/src/markdown-html";
import {
  addTag,
  checkLinkProposal,
  fieldProposalValue,
  LINK_RELS,
  relationTargetId,
  joinTitle,
  MAX_TITLE_LENGTH,
  placeImages,
  proposalFieldKind,
  removeTag,
  type FieldProposalMode,
  type LinkProposal,
  type WorkItemRef,
} from "@boardmate/shared";
import { fieldTitle, fill, t } from "../i18n/en-chat-lazy";

export interface RemoteFieldWriterDeps {
  adoBaseUrl: string;
  projectId: string;
  getToken: () => Promise<string>;
  fetchFn?: typeof fetch;
}

/** The error for a non-ok response: 404 and 401/403 become understandable to
 * the user (for example an ID that doesn't exist), 429 says ADO is throttling
 * requests (nothing was written); others keep the status code. */
function fieldError(status: number, workItemId: number, fallback: string): Error {
  if (status === 404) return new Error(fill(t("chat.itemNotFound"), { id: workItemId }));
  if (status === 401 || status === 403) return new Error(t("chat.itemForbidden"));
  if (status === 429) return new Error(t("chat.throttled"));
  return new Error(`${fallback} (${status})`);
}

/** ADO's own message in a 400 response is capped at this many characters. */
const ADO_MESSAGE_MAX = 300;

/** ADO's error body: `message` (non-empty text) and the structured `typeKey`/`typeName`. */
interface AdoErrorBody {
  message: string | null;
  type: string;
}

export async function adoErrorBody(res: Response): Promise<AdoErrorBody> {
  let body: { message?: unknown; typeKey?: unknown; typeName?: unknown } | null;
  try {
    body = (await res.json()) as typeof body;
  } catch {
    body = null;
  }
  const message = typeof body?.message === "string" && body.message.trim() !== "" ? body.message.trim() : null;
  const type = [body?.typeKey, body?.typeName].filter((x): x is string => typeof x === "string").join(" ");
  return { message, type };
}

/**
 * Structured classification first: exception types for a failed test op
 * or a revision/version conflict (`typeKey`/`typeName`). Which names ADO uses
 * isn't verified live.
 */
const CONFLICT_TYPE = /TestPatchOperationFailed|TestOperationFailed|RevisionMismatch|VersionMismatch|RevisionConflict|UpdateConflict/i;
/**
 * Narrow text fallback: only `/rev`, "test operation" and TF26071 ("changed by
 * someone else"). Never just "test"/"rev"/"revision" — those appear in ordinary
 * rule errors (the Test Result field, the Ready for Test state, the path Project\Test).
 * TF26071 isn't verified live for the REST response.
 */
const CONFLICT_MESSAGE = /\/rev\b|test operation|TF26071/i;

/**
 * The error for a failed field write (the patch always carries `test` on `/rev`).
 * - 409/412 → "The work item changed …" (the test op failed — nothing was written).
 * - 400: a conflict by typeKey/typeName, a conflict message (CONFLICT_MESSAGE)
 *   or no usable message at all → "The work item changed …". Any other
 *   ADO message: ADO is often the only one validating (for example
 *   state transitions and rules), so it's shown — capped, with the field's display
 *   name first. Always shown as text in the card.
 * - Otherwise as fieldError.
 */
async function writeError(res: Response, workItemId: number, field: string): Promise<Error> {
  return (await conflictOrMessage(res, fieldTitle(field), "chat.itemChanged")) ?? fieldError(res.status, workItemId, "couldn't write the field");
}

/**
 * Shared classification for writes with test ops: 409/412, and 400 with a conflict
 * (typeKey/typeName, CONFLICT_MESSAGE or no message) → `changed`.
 * Any other 400 message → `${label}: <ADO's message, capped>`. Others → null.
 */
export async function conflictOrMessage(res: Response, label: string, changed: "chat.itemChanged" | "chat.linkChanged"): Promise<Error | null> {
  if (res.status === 409 || res.status === 412) return new Error(t(changed));
  if (res.status !== 400) return null;
  const { message: text, type } = await adoErrorBody(res);
  if (CONFLICT_TYPE.test(type) || text === null || CONFLICT_MESSAGE.test(text)) return new Error(t(changed));
  return new Error(`${label}: ${capMessage(text)}`);
}

export const capMessage = (text: string): string => (text.length > ADO_MESSAGE_MAX ? `${text.slice(0, ADO_MESSAGE_MAX)}…` : text);

/** The error for a failed link write: ADO's 400 message with "Link" first.
 * Removal carries test ops and is classified like field writes (conflict → "changed"). */
async function linkWriteError(res: Response, workItemId: number, remove: boolean): Promise<Error> {
  const label = t("chat.linkLabel");
  if (remove) return (await conflictOrMessage(res, label, "chat.linkChanged")) ?? fieldError(res.status, workItemId, "couldn't write the field");
  const text = res.status === 400 ? (await adoErrorBody(res)).message : null;
  return text !== null ? new Error(`${label}: ${capMessage(text)}`) : fieldError(res.status, workItemId, "couldn't write the field");
}

/** The work item's REST URL within the project (`query` = optional "fields=…&"). */
const itemUrl = (deps: RemoteFieldWriterDeps, workItemId: number, query = ""): string =>
  `${deps.adoBaseUrl}/${encodeURIComponent(deps.projectId)}/_apis/wit/workitems/${encodeURIComponent(String(workItemId))}?${query}api-version=${ADO_API_VERSION}`;

/** A read with the user's token in the header. A redirect throws instead of
 * being followed (the token must never be sent on to another address). */
async function adoGet(deps: RemoteFieldWriterDeps, url: string): Promise<Response> {
  const token = await deps.getToken();
  return (deps.fetchFn ?? fetch)(url, { headers: { Authorization: `Bearer ${token}` }, redirect: "error" });
}

/** JSON Patch with the user's token in the header; a redirect throws, as in adoGet.
 * If the call itself throws (network error — not an HTTP status) the error is marked `sent`:
 * the patch may have reached ADO. */
async function adoPatch(deps: RemoteFieldWriterDeps, url: string, ops: unknown[]): Promise<Response> {
  const token = await deps.getToken();
  try {
    return await (deps.fetchFn ?? fetch)(url, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json-patch+json" },
      body: JSON.stringify(ops),
      redirect: "error",
    });
  } catch (e) {
    throw Object.assign(e instanceof Error ? e : new Error(String(e)), { sent: true });
  }
}

/** The revision if it's a positive integer, otherwise undefined. */
const validRev = (rev: unknown): number | undefined =>
  typeof rev === "number" && Number.isSafeInteger(rev) && rev > 0 ? rev : undefined;

/** The field card's read: the value (as getFieldValue) and the work item's revision if
 * valid — the card keeps it and writes with a test on exactly that one (K3). */
export interface CurrentRead {
  value: string;
  rev?: number;
}

/** The work item's revision from a read response; if it's missing (or not a
 * positive integer) the write can't be protected → no write. */
function revOf(body: { rev?: unknown }): number {
  const rev = validRev(body.rev);
  if (rev === undefined) throw new Error(t("chat.revReadFailed"));
  return rev;
}

/** The JSON body, or null if it can't be parsed. */
async function jsonOrNull<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * The number of children (`Hierarchy-Forward`) of a work item, read with the user's token (`$expand=relations`).
 * The Insights panel's "+ N children" chip. Errors of any kind → null (no chip).
 */
export async function readChildCount(workItemId: number, deps: RemoteFieldWriterDeps): Promise<number | null> {
  try {
    const res = await adoGet(deps, itemUrl(deps, workItemId, "$expand=relations&"));
    if (!res.ok) return null;
    const body = await jsonOrNull<{ relations?: unknown }>(res);
    if (!body) return null;
    const relations = Array.isArray(body.relations) ? (body.relations as { rel?: unknown }[]) : [];
    return relations.filter((r) => r?.rel === LINK_RELS.child).length;
  } catch {
    return null;
  }
}

/**
 * Writes to a work item field via ADO REST PATCH — for work items that
 * aren't necessarily open in the form (for example approved suggestions from
 * the chat). `rev` is the revision from the read at approval: `test` on
 * `/rev` goes FIRST, so a concurrent change in ADO is never overwritten (then
 * nothing is written and the card says "The work item changed"). Token in the header, never in
 * the URL or body.
 */
export function remoteFieldWriter(deps: RemoteFieldWriterDeps): {
  setFieldValue(workItemId: number, referenceName: string, value: string | number, rev: number): Promise<WorkItemRef | null>;
} {
  return {
    async setFieldValue(workItemId, referenceName, value, rev) {
      const res = await adoPatch(deps, itemUrl(deps, workItemId), [
        { op: "test", path: "/rev", value: rev },
        { op: "add", path: `/fields/${referenceName}`, value },
      ]);
      if (!res.ok) throw await writeError(res, workItemId, referenceName);
      return updatedRef(await jsonOrNull<ReadBody & { id?: unknown }>(res), workItemId);
    },
  };
}

/**
 * The same rev-tested write for one field, returning the work item's new revision (null when the response can't be
 * read): the test steps dialog's Undo writes the previous value back with a test on exactly that revision.
 */
export async function writeFieldTested(deps: RemoteFieldWriterDeps, workItemId: number, referenceName: string, value: string, rev: number): Promise<number | null> {
  const res = await adoPatch(deps, itemUrl(deps, workItemId), [
    { op: "test", path: "/rev", value: rev },
    { op: "add", path: `/fields/${referenceName}`, value },
  ]);
  if (!res.ok) throw await writeError(res, workItemId, referenceName);
  return validRev((await jsonOrNull<{ rev?: unknown }>(res))?.rev) ?? null;
}

/** The work item as it became after the write (ADO's PATCH response), so the chat's
 * chips show the new title/state right away. Unreadable response → null (the write still succeeded). */
function updatedRef(body: (ReadBody & { id?: unknown }) | null, workItemId: number): WorkItemRef | null {
  const f = body?.fields;
  const title = f?.["System.Title"];
  const type = f?.["System.WorkItemType"];
  const state = f?.["System.State"];
  if (body?.id !== workItemId || typeof title !== "string" || typeof type !== "string" || typeof state !== "string") return null;
  return { id: workItemId, title, type, state };
}

/** A read field value as text: a number (Priority) as text, an identity (Assigned to) as the name. */
function fieldText(value: unknown): string {
  if (value === undefined || value === null) return ""; // an empty field is missing from ADO's response
  if (typeof value === "number") return String(value); // Priority
  if (typeof value === "string") return value;
  // Assigned to: identity object { displayName, uniqueName } → the displayed name.
  const { displayName, uniqueName } = value as { displayName?: unknown; uniqueName?: unknown };
  const name = typeof displayName === "string" && displayName !== "" ? displayName : uniqueName;
  if (typeof name !== "string") throw new Error("couldn't read the field (unexpected value)");
  return name;
}

type ReadBody = { rev?: unknown; fields?: Record<string, unknown> };

/**
 * Reads a field's LIVE value via ADO REST — the same access as the writer
 * (the user's token in the header). `getFieldValue` shows the current value in
 * the card; `readField` also returns the revision (append/title/tags at
 * approval) and `readRev` only the revision (other kinds).
 */
export function remoteFieldReader(deps: RemoteFieldWriterDeps): {
  getFieldValue(workItemId: number, referenceName: string): Promise<string>;
  readCurrent(workItemId: number, referenceName: string): Promise<CurrentRead>;
  readField(workItemId: number, referenceName: string): Promise<{ value: string; rev: number }>;
  readRev(workItemId: number): Promise<number>;
} {
  async function read(workItemId: number, referenceName: string): Promise<ReadBody> {
    const res = await adoGet(deps, itemUrl(deps, workItemId, `fields=${encodeURIComponent(referenceName)}&`));
    if (!res.ok) throw fieldError(res.status, workItemId, "couldn't read the field");
    const body = await jsonOrNull<ReadBody>(res);
    if (body === null) throw new Error("couldn't read the field (unexpected response)");
    return body;
  }
  return {
    async getFieldValue(workItemId, referenceName) {
      return fieldText((await read(workItemId, referenceName)).fields?.[referenceName]);
    },
    async readCurrent(workItemId, referenceName) {
      const body = await read(workItemId, referenceName);
      return { value: fieldText(body.fields?.[referenceName]), rev: validRev(body.rev) };
    },
    async readField(workItemId, referenceName) {
      const body = await read(workItemId, referenceName);
      return { value: fieldText(body.fields?.[referenceName]), rev: revOf(body) };
    },
    async readRev(workItemId) {
      return revOf(await read(workItemId, "System.Rev"));
    },
  };
}

/** Everything applyFieldProposal needs: reading (with revision) and protected writing. */
export interface FieldAccess {
  readField(workItemId: number, referenceName: string): Promise<{ value: string; rev: number }>;
  readRev(workItemId: number): Promise<number>;
  /** The work item as it became, if the writer can read it from the response. */
  setFieldValue(workItemId: number, referenceName: string, value: string | number | boolean, rev: number): Promise<WorkItemRef | null | void>;
}

/** Reader + writer with the same access (the user's token). */
export function remoteFieldAccess(deps: RemoteFieldWriterDeps): FieldAccess {
  const { readField, readRev } = remoteFieldReader(deps);
  return { readField, readRev, setFieldValue: remoteFieldWriter(deps).setFieldValue };
}

/** Existing content (HTML) + addition (already HTML). `<br>` in between if the field has content, otherwise just the addition.
 * HTML fields' suggestions are the model's markdown (paragraphs, lists, bold): `markdownToHtml` converts it at write time,
 * here in the client that knows the field's kind; plain text without markdown stays as before (`textToHtml`). */
export function appendFieldValue(live: string, addition: string): string {
  return live.trim() === "" ? addition : `${live}<br>${addition}`;
}

/** An approved field suggestion. Missing `mode` = replace (the proposal chunk). */
export interface ApprovedFieldChange {
  workItemId: number;
  field: string;
  /** replace: the field's whole new value (HTML fields: plain text). append: only the addition, as plain text.
   * add/remove: the tag. */
  newValue: string;
  mode?: FieldProposalMode;
  /** The revision from the card's read (when the card was shown, or at approval
   * for Replace in rich fields). Used for `test` on `/rev` instead of a new
   * read — so nothing is written if the work item changed since the user saw the value.
   * Ignored for kinds based on the live value (append, tags). */
  rev?: number;
}

/**
 * Applies an approved field suggestion, per field kind (shared/field-proposals.ts).
 * The suggestion is validated again with the same rules as the engine; an unknown field,
 * mode or invalid value throws and writes NOTHING (nothing falls back
 * to replace). Each write sends `test` on `/rev` before the change, with
 * the revision from the card's read (`p.rev`) or, without it, a new read
 * (together with the value for kinds based on it). If a read fails,
 * nothing is written. A network error on the patch for an addition (HTML/title
 * append, add tag) gives an error marked `uncertain`: the change may have been saved.
 * - html: newValue is text with simple markdown in both modes. replace writes
 *   markdownToHtml(newValue); if it has image markers ([image N]) and the card's revision,
 *   the field is read and the markers become safe copies of the field's images
 *   (placeImages); without the card's revision the markers are removed.
 *   append reads the live value (HTML, untouched) and writes
 *   live + `<br>` + markdownToHtml(addition); the live value is never converted.
 * - text (Title): plain text; append reads the live title and appends with a
 *   space, at most 255 characters together.
 * - tags: reads the live System.Tags, adds/removes case-insensitively
 *   and keeps the others. No effect (already there/missing) → error, no write.
 * - state: the state name as is (ADO validates the transition).
 * - priority: the integer 1–4.
 * - person (Assigned to): uniqueName as is (the engine has checked it against
 *   the project's people), or "" to remove the assignment — the
 *   latter isn't verified live against ADO.
 * - path (Iteration/Area): the path as is (the engine has checked it
 *   against the project's paths; ADO rejects an unknown one with 400). The move card comes
 *   here per row, so each row reads its own revision at write time.
 */
/** Returns the work item as it became (null if the response couldn't be read). */
export async function applyFieldProposal(p: ApprovedFieldChange, rw: FieldAccess): Promise<WorkItemRef | null> {
  const { workItemId: id, field } = p;
  const mode = p.mode ?? "replace";
  const kind = proposalFieldKind(field);
  if (!kind) throw new Error(`unknown field for the field change: ${field}`);
  const value = fieldProposalValue(field, mode, p.newValue);
  if (value === null) throw new Error(`invalid suggestion for the field change (${field}, ${mode})`);
  // Kinds based on the live value read it and the revision in ONE read.
  const readsValue = kind === "tags" || (mode === "append" && (kind === "html" || kind === "text"));
  if (readsValue) {
    const { value: live, rev } = await rw.readField(id, field);
    let next: string | null;
    // Markers don't belong in an addition (the images are still there): they're removed.
    if (kind === "html") next = appendFieldValue(live, placeImages(markdownToHtml(p.newValue), "").html);
    else if (kind === "text") {
      next = joinTitle(live, value);
      if (next.length > MAX_TITLE_LENGTH) throw new Error(t("chat.titleTooLong"));
    } else {
      next = mode === "add" ? addTag(live, value) : removeTag(live, value);
      if (next === null) throw new Error(fill(t(mode === "add" ? "chat.tagExists" : "chat.tagMissing"), { tag: value, id }));
    }
    try {
      return (await rw.setFieldValue(id, field, next, rev)) ?? null;
    } catch (e) {
      // An addition that may have reached ADO must not be retried blindly (it would be
      // added twice) — Remove tag is safe to retry.
      if (mode !== "remove" && (e as { sent?: unknown }).sent === true) {
        throw Object.assign(new Error(t("chat.maybeSaved")), { uncertain: true });
      }
      throw e;
    }
  }
  const cardRev = validRev(p.rev);
  if (kind === "html") {
    // Markdown → HTML (like the preview). Image markers are only placed with the card's revision
    // (the field card read the field on Apply and showed badges and a warning); `test` on that revision
    // makes the images come from the value the card read. Without it (plans, bulk changes) they're removed.
    let html = markdownToHtml(p.newValue);
    if (placeImages(html, "").html !== html) {
      html = placeImages(html, cardRev ? (await rw.readField(id, field)).value : "").html;
    }
    return (await rw.setFieldValue(id, field, html, cardRev ?? (await rw.readRev(id)))) ?? null;
  }
  const rev = cardRev ?? (await rw.readRev(id));
  switch (kind) {
    case "priority":
      return (await rw.setFieldValue(id, field, Number(value), rev)) ?? null;
    default:
      // text (Title, replace), state, person, path: the value as is.
      return (await rw.setFieldValue(id, field, value, rev)) ?? null;
  }
}

/** Custom HTML fields: markdown → HTML; image markers are removed (the card doesn't read the field's images). */
const dropTokens = (text: string): string => placeImages(markdownToHtml(text), "").html;

/** An approved custom field suggestion, with the revision from the card's read when it has one. */
export type ApprovedCustomField = CustomFieldProposal & {
  /** As ApprovedFieldChange.rev: `test` on `/rev` against the revision the card showed, instead of a new read — so
   * nothing is written if the work item changed since the user saw the value. Ignored for append (live value). */
  rev?: number;
};

/**
 * Writes an approved suggestion for a custom field (field-proposal-v2). The suggestion and
 * the value are checked again with the same rules as the engine (shared/custom-fields)
 * and written with the right JSON type; the revision is the card's (`p.rev`) or, without it,
 * read right before the write.
 */
export async function applyCustomField(p: ApprovedCustomField, rw: FieldAccess): Promise<WorkItemRef | null> {
  const ok = checkCustomFieldProposal(p);
  if (!ok) throw new Error(`invalid suggestion for the field change (${p.field})`);
  const check = checkCustomFieldValue(ok.kind, ok.newValue, ok.allowed);
  if (!check.ok) throw new Error(`${ok.fieldName}: ${check.error}`);
  const id = ok.workItemId;
  if (ok.mode === "append") {
    const { value: live, rev } = await rw.readField(id, ok.field);
    const next = ok.kind === "html" ? appendFieldValue(live, dropTokens(ok.newValue)) : live ? `${live}\n${ok.newValue}` : ok.newValue;
    try {
      return (await rw.setFieldValue(id, ok.field, next, rev)) ?? null;
    } catch (e) {
      // An addition that may have reached ADO isn't retried blindly.
      if ((e as { sent?: unknown }).sent === true) throw Object.assign(new Error(t("chat.maybeSaved")), { uncertain: true });
      throw e;
    }
  }
  // checkCustomFieldProposal keeps only the proposal's own fields: the card's revision is read from `p`.
  const rev = validRev(p.rev) ?? (await rw.readRev(id));
  const value = ok.kind === "html" ? dropTokens(ok.newValue) : check.value;
  return (await rw.setFieldValue(id, ok.field, value, rev)) ?? null;
}

/**
 * Applies an approved link suggestion on the source (the user's token).
 * The relation name comes from LINK_RELS, never from model text.
 * - add: `/relations/-` with the target's URL built from adoBaseUrl and the project ID.
 * - remove: the source's relations are read NOW and the index is looked up (never an
 *   index from the model); `test` ops on `/rev` (the revision that was read) and
 *   `/relations/<i>/url` before `remove`, so a concurrent change never removes
 *   the wrong link. An error on removal is classified like field writes:
 *   conflict → "changed", other 400 → ADO's message with "Link:" first.
 * Not verified live against ADO (for example the status code when the test op fails).
 */
export async function applyLink(p: LinkProposal, deps: RemoteFieldWriterDeps): Promise<void> {
  const link = checkLinkProposal(p);
  if (!link) throw new Error("invalid link suggestion");
  const rel = LINK_RELS[link.type];
  let ops: unknown[];
  if (link.action === "add") {
    const url = `${deps.adoBaseUrl}/${encodeURIComponent(deps.projectId)}/_apis/wit/workItems/${link.targetId}`;
    ops = [{ op: "add", path: "/relations/-", value: { rel, url } }];
  } else {
    const res = await adoGet(deps, itemUrl(deps, link.sourceId, "$expand=relations&"));
    if (!res.ok) throw fieldError(res.status, link.sourceId, "couldn't read the links");
    const body = await jsonOrNull<{ rev?: unknown; relations?: unknown }>(res);
    // The revision is needed for the test op; without it (or without JSON) nothing is written.
    if (typeof body?.rev !== "number") throw new Error(t("chat.linkReadFailed"));
    const relations = (Array.isArray(body.relations) ? body.relations : []) as { rel?: unknown; url?: unknown }[];
    const i = relations.findIndex((r) => r?.rel === rel && relationTargetId(r.url) === link.targetId);
    if (i < 0) throw new Error(t("chat.linkMissing"));
    ops = [
      { op: "test", path: "/rev", value: body.rev },
      { op: "test", path: `/relations/${i}/url`, value: relations[i].url },
      { op: "remove", path: `/relations/${i}` },
    ];
  }
  const res = await adoPatch(deps, itemUrl(deps, link.sourceId), ops);
  if (!res.ok) throw await linkWriteError(res, link.sourceId, link.action === "remove");
}
