import { ADO_API_VERSION } from "@boardmate/shared";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { stripFenceMarkers } from "@boardmate/shared/src/ai/fence";
import { adoReadFetch } from "../ado-fetch";
import { redactSecrets } from "../code/redact";
import { existingIds } from "./move-link-tools";
import { adoFailure, notInProjectResult, parseWorkItemId, type ToolExecContext, type ToolResult } from "./tool-common";

// get_work_item_attachment: a work item's attached files, and the text of one (logs, notes, CSV/JSON/XML/YAML). The
// item is checked with a project-scoped WIQL before anything is read; the file is downloaded from a URL built here
// (the project and the attachment's GUID), never the relation's URL. Only text types up to 256 KB are read; the
// result is at most ~5,000 characters of text (the end for logs), secrets masked and fence markers stripped.

export const GET_WORK_ITEM_ATTACHMENT_TOOL: ToolDefinition = {
  name: "get_work_item_attachment",
  description: "Lists a work item's attachments, or reads a text attachment (log, txt, md, csv, json, xml, yaml) by name.",
  parameters: {
    type: "object",
    properties: { id: { type: "integer" }, name: { type: "string", description: "The file's name; omit to list" } },
    required: ["id"],
  },
};

/** The largest attachment that is read (bytes). */
export const ATTACHMENT_MAX_BYTES = 256 * 1024;
/** The text returned to the model (characters, before JSON escaping). */
const TEXT_MAX = 5000;
const RESULT_MAX = 6000;
const LISTED_MAX = 20;
const TEXT_TYPES = /\.(txt|log|md|csv|json|xml|ya?ml)$/i;
const GUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

type Failure = ToolResult & { ok: false };
const fail = (content: string): Failure => ({ ok: false, content });
const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const str = (x: unknown): string => (typeof x === "string" ? x : "");

interface Attachment {
  id: string;
  name: string;
  size: number;
}

const readable = (a: Attachment) => TEXT_TYPES.test(a.name) && a.size <= ATTACHMENT_MAX_BYTES;
const listed = (all: readonly Attachment[]) =>
  all.slice(0, LISTED_MAX).map((a) => ({ name: a.name, sizeKb: Math.ceil(a.size / 1024), readable: readable(a) }));

/** The body as text, or null when it is larger than `max` bytes (the read stops there). */
async function readTextCapped(res: Response, max: number): Promise<string | null> {
  if (Number(res.headers?.get?.("Content-Length") ?? 0) > max) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  if (!res.body) {
    const t = await res.text();
    return new TextEncoder().encode(t).length > max ? null : t;
  }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return new TextDecoder("utf-8").decode(all);
}

export async function getWorkItemAttachment(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const id = parseWorkItemId(args.id);
  if (id === null) return fail("invalid work item id");
  const found = await existingIds([id], ctx);
  if (!(found instanceof Set)) return found;
  if (!found.has(id)) return notInProjectResult(id);

  const api = `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit`;
  const get = (url: string) => adoReadFetch(ctx.fetchFn, url, { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal });
  const res = await get(`${api}/workitems/${id}?$expand=relations&api-version=${ADO_API_VERSION}`);
  if (!res.ok) return adoFailure(res.status, `work item #${id} was not found in the project`);
  const relations = rec(await res.json().catch(() => null)).relations;
  const all: Attachment[] = (Array.isArray(relations) ? relations : []).map(rec).flatMap((r) => {
    const guid = GUID.exec(str(r.url))?.[1];
    const attrs = rec(r.attributes);
    const name = stripFenceMarkers(str(attrs.name)).replace(/\s+/g, " ").trim().slice(0, 200);
    if (r.rel !== "AttachedFile" || !guid || !name) return [];
    return [{ id: guid.toLowerCase(), name, size: typeof attrs.resourceSize === "number" && attrs.resourceSize >= 0 ? attrs.resourceSize : 0 }];
  });
  if (all.length === 0) return { ok: true, content: JSON.stringify({ id, attachments: [], note: "the work item has no attachments" }) };

  const wanted = typeof args.name === "string" ? args.name.trim().toLowerCase() : "";
  const textOnes = all.filter(readable);
  const pick = wanted ? all.find((a) => a.name.toLowerCase() === wanted) : all.length === 1 ? all[0] : undefined;
  if (!wanted && !pick) return { ok: true, content: JSON.stringify({ id, attachments: listed(all), ...(textOnes.length ? {} : { note: "none can be read as text" }) }) };
  if (!pick) return fail(`#${id} has no attachment with that name — its attachments: ${all.slice(0, LISTED_MAX).map((a) => a.name).join(", ")}`);
  if (!TEXT_TYPES.test(pick.name)) return fail(`${pick.name} is not readable as text (only .txt .log .md .csv .json .xml .yaml)`);
  if (pick.size > ATTACHMENT_MAX_BYTES) return fail(`${pick.name} is too large to read (over 256 KB)`);

  const file = await get(`${api}/attachments/${pick.id}?fileName=${encodeURIComponent(pick.name)}&download=true&api-version=${ADO_API_VERSION}`);
  if (!file.ok) return adoFailure(file.status, `the attachment ${pick.name} was not found`);
  const raw = await readTextCapped(file, ATTACHMENT_MAX_BYTES);
  if (raw === null) return fail(`${pick.name} is too large to read (over 256 KB)`);
  if (raw.includes("\u0000")) return fail(`${pick.name} is not readable as text (binary content)`);

  const text = redactSecrets(stripFenceMarkers(raw.replace(/\r\n?/g, "\n")));
  const tail = /\.log$/i.test(pick.name);
  // The result must stay valid JSON within the cap: shrink the excerpt until the escaped JSON fits.
  let max = TEXT_MAX;
  for (;;) {
    const cut = text.length > max;
    const excerpt = !cut ? text : tail ? `…${text.slice(text.length - max)}` : `${text.slice(0, max)}…`;
    const content = JSON.stringify({ id, name: pick.name, sizeKb: Math.ceil(pick.size / 1024), ...(cut ? { truncated: tail ? "start" : "end" } : {}), text: excerpt });
    if (content.length <= RESULT_MAX || max < 200) return { ok: true, content: content.slice(0, RESULT_MAX) };
    max = Math.floor(max * 0.8);
  }
}
