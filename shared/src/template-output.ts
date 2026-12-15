// parsing the model's answer for templates with several fields
// (`### <Field name>` sections) and review templates (checklist). Strict: only
// known fields and markers, so text in the input never becomes a section
// or a checklist item the model did not write. The type filter is shared by engine and client.

import { isFieldRef, MAX_TEMPLATE_TARGETS } from "./prompt-templates";

const HEADING = /^#{3}\s+(.+?)\s*$/;
const MAX_TYPES = 100;
const MAX_TYPE_NAME = 128;

/** Longest field name in the "Fields to fill in" list (the engine truncates the same way). */
const MAX_SECTION_NAME = 100;

/**
 * The field names the model sees and that the answer's sections are matched against. Cleaned like
 * the engine's input (no line breaks, # or control characters; truncated), so
 * client and engine use the same names. An empty name becomes the reference name, and
 * names that collide (case-insensitive) get the reference name in parentheses.
 */
export function sectionNames(fields: readonly { ref: string; name: string }[]): { ref: string; name: string }[] {
  const clean = fields.map((f) => ({
    ref: f.ref,
    name:
      f.name
        .replace(/[\u0000-\u001f\u007f#]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, MAX_SECTION_NAME) || f.ref,
  }));
  const count = new Map<string, number>();
  for (const f of clean) count.set(f.name.toLowerCase(), (count.get(f.name.toLowerCase()) ?? 0) + 1);
  return clean.map((f) => ((count.get(f.name.toLowerCase()) ?? 0) > 1 ? { ref: f.ref, name: `${f.name} (${f.ref})` } : f));
}

/** The sections per field (reference name → text). Unknown headings and text before the first heading are ignored. */
export function parseSections(text: string, fields: readonly { ref: string; name: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  let current: string | null = null;
  let lines: string[] = [];
  const flush = () => {
    if (current !== null) {
      const body = lines.join("\n").trim();
      if (body) out[current] = body;
    }
    lines = [];
  };
  for (const line of text.split(/\r?\n/)) {
    const m = HEADING.exec(line);
    if (m) {
      flush();
      const name = m[1].toLowerCase();
      current = fields.find((f) => f.name.toLowerCase() === name)?.ref ?? null;
      continue;
    }
    if (current !== null) lines.push(line);
  }
  flush();
  return out;
}

export type CheckMark = "ok" | "missing" | "unclear";
export interface CheckItem {
  mark: CheckMark;
  text: string;
  /** A template id the model suggests running (checked against the list with checkRunnable). */
  run?: string;
}

const CHECK_LINE = /^\s*(?:[-*]\s*)?\[(ok|missing|unclear)\]\s*(.+?)\s*$/i;
// The run marker "(run: <template-id>)" is a wire token shared with the engine's prompt (template-messages.ts).
const RUN = /\s*\(run:\s*([A-Za-z0-9_:.-]{1,100})\)\s*$/i;
export const MAX_CHECK_ITEMS = 20;

/** The checklist's items; lines without a known marker are ignored. */
export function parseChecklist(text: string): CheckItem[] {
  const out: CheckItem[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = CHECK_LINE.exec(line);
    if (!m) continue;
    let body = m[2];
    const run = RUN.exec(body);
    if (run) body = body.slice(0, run.index).trim();
    if (!body) continue;
    out.push({ mark: m[1].toLowerCase() as CheckMark, text: body.slice(0, 300), ...(run ? { run: run[1] } : {}) });
    if (out.length >= MAX_CHECK_ITEMS) break;
  }
  return out;
}

/** A suggested run id only if it is among the templates that may run. */
export function checkRunnable(id: string | undefined, allowed: readonly string[]): string | undefined {
  return id !== undefined && allowed.includes(id) ? id : undefined;
}

/** The template's type filter: missing or empty types apply to all types. */
export function templateAppliesToType(t: { types?: readonly string[] }, type: string): boolean {
  if (!t.types || t.types.length === 0) return true;
  const want = type.toLowerCase();
  return t.types.some((x) => x.toLowerCase() === want);
}

/** The template's `targets` as stored: 2–4 valid reference names (duplicates merged),
 * otherwise undefined. All or nothing: a template that loses a target would write the wrong field. */
export function validTemplateTargets(x: unknown): string[] | undefined {
  if (!Array.isArray(x) || !x.every((t): t is string => typeof t === "string" && isFieldRef(t))) return undefined;
  const refs = [...new Set(x)];
  return refs.length >= 2 && refs.length <= MAX_TEMPLATE_TARGETS ? refs : undefined;
}

/** At most this many wiki pages per template. */
export const MAX_TEMPLATE_WIKI_PAGES = 3;
/** The wiki source's page reference: "wiki:" + base64url (WikiSource, REF_ENCODED_MAX 8,000). */
const WIKI_REF = /^wiki:[A-Za-z0-9_-]{1,8000}$/;

/** The template's `wikiPages` as stored: 1–3 valid, unique page references, otherwise undefined. */
export function validTemplateWikiPages(x: unknown): string[] | undefined {
  if (!Array.isArray(x) || !x.every((r): r is string => typeof r === "string" && WIKI_REF.test(r))) return undefined;
  const refs = [...new Set(x)];
  return refs.length >= 1 && refs.length <= MAX_TEMPLATE_WIKI_PAGES ? refs : undefined;
}

/** The template's `types` as stored: non-empty names up to the cap; no list = undefined. */
export function validTemplateTypes(x: unknown): string[] | undefined {
  if (!Array.isArray(x)) return undefined;
  return x.filter((t): t is string => typeof t === "string" && t !== "" && t.length <= MAX_TYPE_NAME).slice(0, MAX_TYPES);
}
