import { textToHtml } from "./html";
import { sanitizeHtml } from "./sanitize-html";

// Template model v2: output format, variables and how the answer is written to
// the field. Shared by the engine (prompt and validation) and the extension
// (form values and writing), so both interpret the template the same way.

/** How the model is asked to answer and how the answer is written. "checklist": review, never written. */
export type TemplateFormat = "text" | "list" | "formatted" | "checklist";
export const TEMPLATE_FORMATS: readonly TemplateFormat[] = ["text", "list", "formatted", "checklist"];
/** At most this many targets in a template with several fields. */
export const MAX_TEMPLATE_TARGETS = 4;

/** New, optional fields in a template. When missing, today's behavior applies. */
export interface TemplateV2Fields {
  format?: TemplateFormat;
  /** Example of the desired answer. Shown to the model, never written to the field. */
  example?: string;
  /** Reference name of the field the template writes to. */
  target?: string;
  /** Work item types where the template is shown; missing = all. */
  types?: string[];
  /** Several fields in one run: 2–4 reference names. Takes precedence over `target`. */
  targets?: string[];
  /** Pinned wiki pages: 1–3 of the wiki source's page references (`wiki:<base64url>`). */
  wikiPages?: string[];
}

export const FIXED_VARIABLES = [
  "title",
  "type",
  "status",
  "tags",
  "iteration",
  "area",
  "assigned_to",
  "description",
  "acceptance_criteria",
  "repro_steps",
  "field",
  "parent",
  "children",
  "comments",
  "wiki",
  "project_context",
] as const;
export type FixedVariable = (typeof FIXED_VARIABLES)[number];

/** Variables read from the form, with the field's reference name. */
export const FORM_VARIABLE_FIELDS: Record<
  "title" | "type" | "status" | "tags" | "iteration" | "area" | "assigned_to" | "description" | "acceptance_criteria" | "repro_steps",
  string
> = {
  title: "System.Title",
  type: "System.WorkItemType",
  status: "System.State",
  tags: "System.Tags",
  iteration: "System.IterationPath",
  area: "System.AreaPath",
  assigned_to: "System.AssignedTo",
  description: "System.Description",
  acceptance_criteria: "Microsoft.VSTS.Common.AcceptanceCriteria",
  repro_steps: "Microsoft.VSTS.TCM.ReproSteps",
};

/** The input for a template without variables. The client sends and
 * the engine builds the same block, so the list lives only here. */
export const STANDARD_BLOCK: readonly FixedVariable[] = ["title", "type", "status", "description", "field"];

export const MAX_VARIABLE_CHARS = 4000;
export const MAX_COMMENTS_CHARS = 3000;
export const MAX_CHILDREN = 20;
export const MAX_COMMENTS = 5;

/** The variables a template uses. `fields` are the reference names from `{{field:<ref>}}`
 * (without prefix, in the original casing); the form value is sent under the key
 * `field:<ref>`. `unknown` is any other `{{…}}`, trimmed, as written. */
export interface UsedVariables {
  fixed: FixedVariable[];
  fields: string[];
  unknown: string[];
}

// Unicode letters: custom fields can have non-ASCII letters in the reference name (e.g. Custom.Priorité);
// how ADO forms the name is not verified live. Hyphens: custom fields can
// be named Custom.<GUID>. The reference name is never interpreted; the display name is what is shown.
const FIELD_REF = /^\p{L}[\p{L}\p{N}_.-]{0,127}$/u;
/** Workflow and board fields that must never be a template's write target (they are governed by
 * the process's rules, not free text). Lowercase; compare with the reference name in lowercase.
 * Picklists and identity fields are also excluded via the field's own flags. */
export const NON_TARGET_FIELDS: ReadonlySet<string> = new Set([
  "system.state",
  "system.reason",
  "system.boardcolumn",
  "system.boardcolumndone",
  "system.boardlane",
]);

/** The prefix for `{{field:<ref>}}` and for the form value's key. */
export const FIELD_PREFIX = "field:";

/** Looks like a field's reference name (e.g. "Custom.Risk"). */
export function isFieldRef(s: string): boolean {
  return FIELD_REF.test(s);
}

/** Parses `{{name}}` in one or more texts. Tolerates spaces and casing and
 * counts each variable once, in the order it first appears. */
export function templateVariables(...texts: string[]): UsedVariables {
  const used: UsedVariables = { fixed: [], fields: [], unknown: [] };
  const seen = new Set<string>();
  for (const text of texts) {
    let pos = 0;
    for (;;) {
      const open = text.indexOf("{{", pos);
      if (open < 0) break;
      const close = text.indexOf("}}", open + 2);
      if (close < 0) break;
      // The nearest opening before the closing, so "{{ broken {{status}}" gives status.
      const start = text.lastIndexOf("{{", close - 2);
      pos = close + 2;
      const raw = text.slice(start + 2, close).trim();
      if (!raw) continue;
      const lower = raw.toLowerCase();
      const key = lower.startsWith(FIELD_PREFIX) ? FIELD_PREFIX + lower.slice(FIELD_PREFIX.length).trim() : lower;
      if (seen.has(key)) continue;
      seen.add(key);
      if ((FIXED_VARIABLES as readonly string[]).includes(lower)) {
        used.fixed.push(lower as FixedVariable);
      } else if (key.startsWith(FIELD_PREFIX) && FIELD_REF.test(raw.slice(FIELD_PREFIX.length).trim())) {
        used.fields.push(raw.slice(FIELD_PREFIX.length).trim());
      } else {
        used.unknown.push(raw);
      }
    }
  }
  return used;
}

/** Turns the model's answer into the field's value according to the format. */
export function toFieldValue(format: TemplateFormat, text: string): string {
  if (format === "formatted") return sanitizeHtml(text);
  if (format === "text") return textToHtml(text);
  const items = text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-*•]\s+/, ""))
    .filter((line) => line !== "");
  return items.length ? `<ul>${items.map((item) => `<li>${textToHtml(item)}</li>`).join("")}</ul>` : "";
}
