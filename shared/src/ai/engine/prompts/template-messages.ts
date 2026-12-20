import { withDefaultLanguage, type UiLanguage } from "../../../ui-language";
import {
  FIELD_PREFIX,
  FIXED_VARIABLES,
  isFieldRef,
  MAX_COMMENTS_CHARS,
  MAX_FIELD_CHARS,
  MAX_VARIABLE_CHARS,
  STANDARD_BLOCK,
  templateVariables,
  type CompleteTarget,
  type FixedVariable,
  type TemplateFormat,
} from "@boardmate/shared";
import type { ChatMessage } from "../../chat-provider";
import type { RelatedValues } from "../workitem/related-context";
import { DEFAULTS_BY_ID, OUTPUT_RULES } from "./defaults";
import { MAX_WIKI_CHARS } from "./wiki-pages";
import {
  adhocSystemPrompt,
  BASE_PROMPT,
  buildUserMessage,
  FIELD_LANGUAGE_RULE,
  TEMPLATE_BASE_PROMPT,
  FALLBACK_INSTRUCTION,
  stripFenceMarkers,
  withProjectContext,
  type PromptTemplateV2,
} from "./prompt-library";

// Template model v2: the system message has only the instruction,
// the format, the example and the project context. The work item's values go in
// the user message, inside the delimiters, as labeled sections. `{{name}}` in
// the instruction becomes a reference to the section, never the value itself.

/** Values the engine fetches itself from ADO (parent, children, comments). */
export type { RelatedValues } from "../workitem/related-context";

const LABELS: Record<FixedVariable, string> = {
  title: "Title",
  type: "Type",
  status: "Status",
  tags: "Tags",
  iteration: "Iteration",
  area: "Area",
  assigned_to: "Assigned to",
  description: "Description",
  acceptance_criteria: "Acceptance criteria",
  repro_steps: "Repro steps",
  field: "Target field content",
  parent: "Parent",
  children: "Children",
  comments: "Comments",
  wiki: "Wiki pages",
  project_context: "Project context",
};

/** The standard block when the template uses no variable. */

const FORMAT_RULES: Record<TemplateFormat, string> = {
  text: OUTPUT_RULES,
  list: "Answer format: one point per line — no introduction, no headings, no comments.",
  formatted:
    "Answer format: HTML with only the tags p, ul, ol, li, strong, em, h3, h4, code, pre, br; no attributes.",
  checklist:
    "Answer format: one line per check that starts with [ok], [missing] or [unclear], " +
    "followed by a short reason — no introduction, no headings, no summary. Write the tokens exactly as shown.",
};

/** Several targets: the field names are in the input, never here. */
const SECTIONS_RULE =
  "The answer must have one section per field in the list \"Fields to fill in\" in the input: a line of its own with " +
  "### <field name>, with the name exactly as in the list, followed by the field's text. Write nothing before the first " +
  "section and no other headings with ###. The format below applies to the text within each section.";
const TARGETS_HEADING = "Fields to fill in";
/** Images in the target field are markers; the rule is only given when
 * the input has a marker. The client puts the images back from the field's current value. */
export const IMAGE_RULE =
  "The input contains image markers such as [image 1]. Keep each marker exactly as written, on a line of its own, " +
  "where the image belongs in the new text. Do not remove any and do not make up new ones.";
const IMAGE_TOKEN = /\[image ?\d{1,3}\]/i;
const RUNNABLE_RULE =
  "If an issue can be fixed with one of the templates below, end the line with (run: <template-id>). " +
  "Only use these template ids:";
const MAX_NAME_CHARS = 100;

/** Runnable template in a review: id and title from the stored templates, never from the model. */
export interface RunnableTemplate {
  id: string;
  title: string;
}

/** One line without line breaks, #, delimiter markers or control characters. */
function oneLine(text: string): string {
  return stripFenceMarkers(text)
    .replace(/[\u0000-\u001f\u007f#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_CHARS);
}

const isMulti = (targets: CompleteTarget[] | undefined): targets is CompleteTarget[] =>
  targets !== undefined && targets.length >= 2;

const EXAMPLE_HEADING = "Example of the desired answer (style and form only, not content):";
const EMPTY = "(empty)";
const FIXED = new Set<string>(FIXED_VARIABLES);

const fieldLabel = (ref: string): string => `Field ${ref}`;
/**
 * `{{title}}` → "(see Title in the input)": a pointer to the value, read as the thing itself ("Write a description of
 * (see Title …)"). "the Title section" read as a heading: the model described the section instead of the work item.
 */
const reference = (label: string): string => `(see ${label} in the input)`;

/** Replaces `{{name}}` with a reference. Same parsing as `templateVariables`:
 * tolerates spaces and case, and an unknown variable is left as it is. */
function replaceVariables(text: string, hasContext: boolean): string {
  return text.replace(/\{\{([^{}]*)\}\}/g, (whole, inner: string) => {
    const raw = inner.trim();
    const lower = raw.toLowerCase();
    if (lower === "project_context") return hasContext ? "(see the project context below)" : "(no project context)";
    if (FIXED.has(lower)) return reference(LABELS[lower as FixedVariable]);
    if (lower.startsWith(FIELD_PREFIX)) {
      const ref = raw.slice(FIELD_PREFIX.length).trim();
      if (isFieldRef(ref)) return reference(fieldLabel(ref));
    }
    return whole;
  });
}

function capFor(variable: string): number {
  if (variable === "comments") return MAX_COMMENTS_CHARS;
  if (variable === "wiki") return MAX_WIKI_CHARS;
  // The target field is the current input and keeps its cap.
  if (variable === "field") return MAX_FIELD_CHARS;
  return MAX_VARIABLE_CHARS;
}

/** Removes delimiter markers and caps at the variable's limit. */
function cleanValue(variable: string, value: string): string {
  return stripFenceMarkers(value).slice(0, capFor(variable));
}

const section = (label: string, value: string): string => `### ${label}\n${value === "" ? EMPTY : value}`;

/** The variables the template uses, as a list of names without content (for logging and
 * statistics): fixed variables and `field:<ref>`. Unknown ones are left out, since they are
 * free text. */
export function usedTemplateVariables(template: PromptTemplateV2 | null): string[] {
  if (!template) return [];
  const used = templateVariables(template.system, template.example ?? "");
  return [...used.fixed, ...used.fields.map((ref) => FIELD_PREFIX + ref)];
}


/**
 * An existing custom template that uses nothing from v2 (format, example, target
 * or variables). It keeps its system prompt verbatim, so that templates that
 * nobody has edited do not change behavior (the anti-goal). The default templates do not count
 * here: they are changed on purpose.
 */
function isLegacyTemplate(t: PromptTemplateV2): boolean {
  if (DEFAULTS_BY_ID.has(t.id)) return false;
  if (t.format !== undefined || t.example !== undefined || t.target !== undefined) return false;
  const used = templateVariables(t.system);
  return used.fixed.length === 0 && used.fields.length === 0;
}

function systemMessage(args: {
  template: PromptTemplateV2 | null;
  adhoc?: string;
  context: string;
  format: TemplateFormat;
  targets?: CompleteTarget[];
  runnable?: RunnableTemplate[];
  /** The input has image markers. */
  images?: boolean;
  defaultLanguage?: UiLanguage;
}): string {
  const imageRule = args.images ? `\n\n${IMAGE_RULE}` : "";
  const lang = args.defaultLanguage ?? "en";
  if (!args.template && args.adhoc) return withProjectContext(adhocSystemPrompt(args.adhoc, withDefaultLanguage(BASE_PROMPT, lang)) + imageRule, args.context);
  if (args.template && isLegacyTemplate(args.template)) return withProjectContext(args.template.system + imageRule, args.context);
  const hasContext = args.context !== "";
  // A standard template's instruction is Boardmate's own text; a project or organization template is someone's words.
  const own = args.template?.system ?? FALLBACK_INSTRUCTION;
  const instruction = replaceVariables(args.template && DEFAULTS_BY_ID.has(args.template.id) ? withDefaultLanguage(own, lang) : own, hasContext);
  // The template path's base says "never make up facts" once for every template; the language rule only when the
  // instruction has none of its own (the built-in ones write into work item fields: the work item's language).
  const parts = [/\blanguage\b/i.test(instruction) ? TEMPLATE_BASE_PROMPT : `${TEMPLATE_BASE_PROMPT} ${withDefaultLanguage(FIELD_LANGUAGE_RULE, lang)}`, instruction];
  // The rule is added unless a custom template has already written it in verbatim.
  const rule = FORMAT_RULES[args.format];
  if (isMulti(args.targets)) parts.push(SECTIONS_RULE);
  if (!instruction.includes(rule)) parts.push(rule);
  if (args.images) parts.push(IMAGE_RULE);
  if (args.format === "checklist" && args.runnable && args.runnable.length > 0) {
    parts.push([RUNNABLE_RULE, ...args.runnable.map((r) => `- ${r.id}: ${oneLine(r.title)}`)].join("\n"));
  }
  // The example shows the template's own format: when downgraded (old client, string field) it does not fit.
  const formatKept = !args.template?.format || args.template.format === args.format;
  const example = formatKept ? args.template?.example?.trim() : undefined;
  if (example) parts.push(`${EXAMPLE_HEADING}\n${replaceVariables(example, hasContext)}`);
  return withProjectContext(parts.join("\n\n"), args.context);
}

function userContent(args: {
  template: PromptTemplateV2 | null;
  adhoc?: string;
  values: Record<string, string>;
  related: RelatedValues;
  useVariables?: boolean;
  targets?: CompleteTarget[];
}): string {
  const body = templateBody(args);
  if (!isMulti(args.targets)) return body;
  const names = args.targets.map((t) => `- ${oneLine(t.name) || t.ref}`);
  return `${body}\n\n${section(TARGETS_HEADING, names.join("\n"))}`;
}

function templateBody(args: {
  template: PromptTemplateV2 | null;
  adhoc?: string;
  values: Record<string, string>;
  related: RelatedValues;
  useVariables?: boolean;
}): string {
  // Writing mode keeps the current form: only the field's content inside the delimiters.
  if (!args.template && args.adhoc) return cleanValue("field", args.values.field ?? "");

  const valueOf = (variable: FixedVariable): string => {
    if (variable === "parent" || variable === "children" || variable === "comments" || variable === "wiki") {
      return args.related[variable] ?? "";
    }
    return args.values[variable] ?? "";
  };

  const used =
    args.template && args.useVariables !== false
    ? templateVariables(args.template.system, args.template.example ?? "")
    : { fixed: [], fields: [], unknown: [] };
  const fixed = used.fixed.filter((v) => v !== "project_context");
  // The wiki pages are included even without {{wiki}}; with the variable they go where it is.
  const wiki = cleanValue("wiki", args.related.wiki ?? "");
  const wikiSection = wiki ? [section(LABELS.wiki, wiki)] : [];

  // {{wiki}} only refers to the pages (like {{project_context}}): a template whose only
  // variable is {{wiki}} gets the standard input, not just the wiki section.
  if (fixed.every((v) => v === "wiki") && used.fields.length === 0) {
    const target = cleanValue("field", valueOf("field"));
    const sections: string[] = [];
    for (const variable of STANDARD_BLOCK) {
      if (variable === "field") continue;
      const value = cleanValue(variable, valueOf(variable));
      // Empty values and a description that is the target field are left out, so that
      // the input stays small.
      if (value === "" || (variable === "description" && value === target)) continue;
      sections.push(section(LABELS[variable], value));
    }
    sections.push(...wikiSection, section(LABELS.field, target));
    return sections.join("\n\n");
  }

  return [
    ...fixed.map((v) => section(LABELS[v], cleanValue(v, valueOf(v)))),
    ...used.fields.map((ref) => section(fieldLabel(ref), cleanValue(FIELD_PREFIX + ref, args.values[FIELD_PREFIX + ref] ?? ""))),
    ...(fixed.includes("wiki") ? [] : wikiSection),
  ].join("\n\n");
}

/**
 * Builds the messages for /ai/complete. `values` are the form values (key =
 * variable or `field:<ref>`), `related` is what the engine fetched from ADO. Only
 * variables the template uses are sent; without variables the standard block is used.
 */
export function buildTemplateMessages(args: {
  template: PromptTemplateV2 | null;
  adhoc?: string;
  values: Record<string, string>;
  related: RelatedValues;
  context: string;
  format: TemplateFormat;
  /** false: ignore the template's variables and use the standard block (old client without values). */
  useVariables?: boolean;
  /** Two or more: one `### <field name>` section per field. One target gives the current messages. */
  targets?: CompleteTarget[];
  /** Checklist: templates the review may suggest with "(run: id)". */
  runnable?: RunnableTemplate[];
  /** The organization's language: the fallback in Boardmate's own language rules (never in a template someone wrote). */
  defaultLanguage?: UiLanguage;
}): ChatMessage[] {
  const headings = args.format === "formatted" || isMulti(args.targets);
  const user = userContent(args);
  const images = IMAGE_TOKEN.test(user);
  return [
    { role: "system", content: systemMessage({ ...args, images }) },
    { role: "user", content: buildUserMessage(user, headings) },
  ];
}
