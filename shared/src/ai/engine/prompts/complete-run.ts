import type { UiLanguage } from "../../../ui-language";
import {
  FIELD_PREFIX,
  FORM_VARIABLE_FIELDS,
  isFieldRef,
  isValidCompleteRequest,
  MAX_FIELD_CHARS,
  MAX_TEMPLATE_TARGETS,
  MAX_VARIABLE_CHARS,
  stripImages,
  type CompleteRequest,
  type CompleteTarget,
  type Outcome,
  type SseChunk,
  type TemplateFormat,
} from "@boardmate/shared";
import type { ChatMessage, ChatProvider } from "../../chat-provider";
import type { AiFailure } from "../../error-message";
import type { FieldKind } from "../workitem/field-types";
import type { RelatedVariable } from "../workitem/related-context";
import { DEFAULTS_BY_ID } from "./defaults";
import { itemFieldRefs, targetValue } from "./item-values";
import { resolvePrompt, type PromptTemplate } from "./prompt-library";
import { buildTemplateMessages, usedTemplateVariables, type RelatedValues, type RunnableTemplate } from "./template-messages";
import type { TemplateWikiPages } from "./wiki-pages";
import { inlineTemplate } from "../settings/prompt-template-reader";

// A field suggestion (/ai/complete) from a checked request to the model's stream, without sign-in, access, rate limits,
// statistics or logging; the browser runs this.

const TEMPLATE_ID = /^[\w-]{1,128}$/;
/** Fields whose suggestions are short (titles, tags): the "Titles, tags and short rewrites" level. */
const SHORT_FIELDS: ReadonlySet<string> = new Set(["System.Title", "System.Tags"]);
const RELATED_VARIABLES: readonly RelatedVariable[] = ["parent", "children", "comments"];
/** Form variables the client may send. Parent, children and comments are read from Azure DevOps here. */
const FORM_KEYS = new Set<string>([...Object.keys(FORM_VARIABLE_FIELDS), "field"]);
const MAX_VALUE_KEYS = 64;
const MAX_TARGET_NAME = 200;
const MAX_TYPE_NAME = 128;
/** This many runnable templates may the model see; more in the request are cut off. */
const MAX_RUNNABLE = 20;
/** More ids than this are rejected (protection against huge lists). The panel sends all templates shown. */
const MAX_RUNNABLE_IDS = 200;

/** target and templateId beyond the shape check in shared. */
function hasValidRefs(body: CompleteRequest): boolean {
  return (
    (body.target === undefined || isFieldRef(body.target)) &&
    (body.templateId === undefined || TEMPLATE_ID.test(body.templateId)) &&
    (body.targets === undefined ||
      (body.targets.length <= MAX_TEMPLATE_TARGETS &&
        body.targets.every((t) => isFieldRef(t.ref) && t.name.length <= MAX_TARGET_NAME))) &&
    (body.type === undefined || body.type.length <= MAX_TYPE_NAME) &&
    (body.runnable === undefined || (body.runnable.length <= MAX_RUNNABLE_IDS && body.runnable.every((id) => TEMPLATE_ID.test(id))))
  );
}

/** Only known keys (fixed form variables and `field:<ref>`), capped values. */
export function cleanFormValues(values: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(values ?? {})) {
    if (Object.keys(out).length >= MAX_VALUE_KEYS) break;
    const known = FORM_KEYS.has(key) || (key.startsWith(FIELD_PREFIX) && isFieldRef(key.slice(FIELD_PREFIX.length)));
    if (known) out[key] = value.slice(0, key === "field" ? MAX_FIELD_CHARS : MAX_VARIABLE_CHARS);
  }
  return out;
}

export type CheckedComplete =
  | { ok: true; body: CompleteRequest; /** The editor's test run; undefined for a stored template. */ inline?: PromptTemplate }
  | { ok: false; error: "invalid request" | "invalid template" };

/** The request's shape, before anything is read. */
export function checkCompleteRequest(body: unknown): CheckedComplete {
  if (!isValidCompleteRequest(body) || !hasValidRefs(body)) return { ok: false, error: "invalid request" };
  // Test run: the template comes from the editor and is validated like a stored template.
  if (body.inlineTemplate === undefined) return { ok: true, body };
  const inline = inlineTemplate(body.inlineTemplate);
  return inline ? { ok: true, body, inline } : { ok: false, error: "invalid template" };
}

/** What a field suggestion reads, already bound to the user, the organization and the project. */
export interface CompletionReads {
  promptTemplates: () => Promise<{ org: PromptTemplate[]; project: PromptTemplate[] }>;
  projectContext: () => Promise<string>;
  /** Parent, children and comments for the template's variables. Never throws. */
  relatedContext: (workItemId: number, need: RelatedVariable[]) => Promise<RelatedValues>;
  /** What the target field accepts (html/text); null = unknown. */
  fieldKind: (refName: string) => Promise<FieldKind | null>;
  /** The work item's values (test run, Insights); null = not in the project. */
  itemValues: (workItemId: number, fieldRefs: string[]) => Promise<Record<string, string> | null>;
  /** The template's pinned wiki pages. */
  wikiPages: (refs: string[]) => Promise<TemplateWikiPages>;
}

export type PreparedCompletion =
  | { ok: false; error: "the work item is not in the project" }
  | {
      ok: true;
      messages: ChatMessage[];
      /** The resolved template; null for an ad hoc prompt. */
      template: PromptTemplate | null;
      /** The variables the template uses. */
      variables: string[];
      /** Titles and tags are short work (the Fast level); everything else is a field suggestion. */
      work: "title" | "field";
      wiki: TemplateWikiPages | null;
    };

/** The model's messages for a checked request. The work item's content stays in the user message. */
export async function prepareCompletion(
  checked: Extract<CheckedComplete, { ok: true }>,
  reads: CompletionReads,
  /** The organization's language: the fallback when the work item has no text to follow. */
  defaultLanguage: UiLanguage = "en",
): Promise<PreparedCompletion> {
  const { body, inline } = checked;
  // Images are removed before capping (a data URI would otherwise eat up the cap), and no address reaches the model.
  const field = stripImages(body.fieldContent).slice(0, MAX_FIELD_CHARS);
  const { org: orgTemplates, project: projectTemplates } = await reads.promptTemplates();
  // A default id is only looked up in the built-in catalog, never among stored templates.
  const chosenTemplate = body.templateId
    ? (DEFAULTS_BY_ID.get(body.templateId) ??
      projectTemplates.find((t) => t.id === body.templateId) ??
      orgTemplates.find((t) => t.id === body.templateId))
    : undefined;
  const adhoc = body.adhocPrompt?.trim() ? body.adhocPrompt.slice(0, MAX_FIELD_CHARS) : undefined;
  const template =
    inline ?? chosenTemplate ?? (adhoc ? null : resolvePrompt(body.feature, { orgTemplates, projectTemplates, type: body.type }).template);
  // Several targets: only the template's own targets, in the template's order; the names come from the client.
  // The test run has no names: the reference names apply, as in the prompt preview.
  const targets: CompleteTarget[] | undefined = template?.targets
    ?.map((ref) => body.targets?.find((t) => t.ref === ref) ?? (inline ? { ref, name: ref } : undefined))
    .filter((t): t is CompleteTarget => t !== undefined);
  const multi = targets !== undefined && targets.length >= 2;
  // Runnable templates are looked up here, so that the titles never come from the client.
  const known = [...DEFAULTS_BY_ID.values(), ...projectTemplates, ...orgTemplates];
  const runnable: RunnableTemplate[] = [...new Set(body.runnable ?? [])]
    .flatMap((id) => {
      const t = known.find((k) => k.id === id);
      return t ? [{ id: t.id, title: t.title }] : [];
    })
    .slice(0, MAX_RUNNABLE);

  // An old client sends neither values nor target: it only gets the standard block from fieldContent.
  const oldClient = !inline && body.values === undefined && body.target === undefined && body.targets === undefined;
  // Without values the client has sent no form values: the template's variables are ignored.
  // The test run has no form: the work item is read here, as in the prompt preview.
  const useVariables = inline !== undefined || body.values !== undefined;
  const variables = useVariables ? usedTemplateVariables(template) : [];
  let values = cleanFormValues(body.values);
  if (inline) {
    const itemValues = await reads.itemValues(body.workItemId, itemFieldRefs(inline, variables));
    if (!itemValues) return { ok: false, error: "the work item is not in the project" };
    values = { ...itemValues, ...values };
    values.field ??= targetValue(itemValues, inline.targets?.[0] ?? inline.target);
  }
  // The Insights dialog (no form): a saved template gets its variables from the work item here.
  if (!inline && body.readItemValues === true && template) {
    const itemValues = await reads.itemValues(body.workItemId, itemFieldRefs(template, variables));
    if (!itemValues) return { ok: false, error: "the work item is not in the project" };
    values = { ...itemValues, ...values };
  }
  values.field ??= field;
  const need = RELATED_VARIABLES.filter((v) => variables.includes(v));
  const target = body.target ?? template?.target;
  const kindRefs = multi ? targets.map((t) => t.ref) : target ? [target] : [];
  const wanted: TemplateFormat = oldClient || !template ? "text" : (template.format ?? "text");
  const wikiRefs = template?.wikiPages ?? [];
  const [context, related, kind, wiki] = await Promise.all([
    reads.projectContext(),
    need.length > 0 ? reads.relatedContext(body.workItemId, need) : Promise.resolve({}),
    // String fields (Title, Tags, Custom.* of type string …) only take text.
    // With several targets, one string field is enough to make all sections text.
    wanted !== "text" && wanted !== "checklist" ? Promise.all(kindRefs.map((ref) => reads.fieldKind(ref))) : Promise.resolve([]),
    wikiRefs.length > 0 ? reads.wikiPages(wikiRefs) : Promise.resolve(null),
  ]);
  const format: TemplateFormat = kind.includes("text") ? "text" : wanted;
  // The values never go in the system message. Field suggestions are never written directly: the user
  // reviews and applies them before anything is saved.
  const messages = buildTemplateMessages({
    template,
    adhoc,
    values,
    related: wiki?.text ? { ...related, wiki: wiki.text } : related,
    context,
    format,
    useVariables,
    ...(multi ? { targets } : {}),
    ...(format === "checklist" ? { runnable } : {}),
    defaultLanguage,
  });
  const work = kindRefs.length > 0 && kindRefs.every((ref) => SHORT_FIELDS.has(ref)) ? "title" : "field";
  return { ok: true, messages, template, variables, work, wiki };
}

/** "Based on": the wiki pages before the answer, and how many could not be read. */
export function sourcesChunk(wiki: TemplateWikiPages): SseChunk {
  return { type: "sources", sources: wiki.sources, ...(wiki.unread > 0 ? { unreadWikiPages: wiki.unread } : {}) };
}

/** Streams the model's answer as chunks. The answer goes straight to the panel, so it is never retried. */
export async function streamCompletion(args: {
  provider: ChatProvider;
  messages: ChatMessage[];
  model: string;
  signal: AbortSignal;
  timeoutMs: number;
  write: (chunk: SseChunk) => void;
  classifyError: (error: unknown) => AiFailure;
  onError?: (error: unknown) => void;
}): Promise<{ outcome: Outcome; tokensIn: number; tokensOut: number; cachedIn?: number }> {
  let tokensIn = 0;
  let tokensOut = 0;
  let cachedIn = 0;
  if (args.signal.aborted) return { outcome: "aborted", tokensIn, tokensOut };
  try {
    for await (const c of args.provider.stream(args.messages, { model: args.model, signal: args.signal, timeoutMs: args.timeoutMs })) {
      if (args.signal.aborted) return { outcome: "aborted", tokensIn, tokensOut };
      if (c.text) args.write({ type: "delta", text: c.text });
      if (c.done) {
        tokensIn = c.tokensIn ?? 0;
        tokensOut = c.tokensOut ?? 0;
        cachedIn = c.cachedIn ?? 0;
        args.write({ type: "done" });
      }
    }
    return { outcome: "ok", tokensIn, tokensOut, cachedIn };
  } catch (e) {
    if (args.signal.aborted) return { outcome: "aborted", tokensIn, tokensOut };
    args.onError?.(e);
    args.write({ type: "error", ...args.classifyError(e) });
    return { outcome: "error", tokensIn, tokensOut };
  }
}
