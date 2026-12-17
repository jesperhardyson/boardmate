import type { UiLanguage } from "../../../ui-language";
import type { CompleteTarget, TemplateFormat } from "@boardmate/shared";
import type { RelatedVariable } from "../workitem/related-context";
import { cleanFormValues, type CompletionReads } from "./complete-run";
import { itemFieldRefs, targetValue } from "./item-values";
import type { PromptTemplate } from "./prompt-library";
import { buildTemplateMessages, usedTemplateVariables } from "./template-messages";

// The editor's test run, part 1: exactly what the model would get for a template against a real
// work item, without a model call and without anything being written.

const RELATED: readonly RelatedVariable[] = ["parent", "children", "comments"];

export interface PromptPreview {
  system: string;
  user: string;
  chars: number;
  approxTokens: number;
}

export async function previewPrompt(
  template: PromptTemplate,
  workItemId: number,
  clientValues: Record<string, string> | undefined,
  reads: Pick<CompletionReads, "projectContext" | "relatedContext" | "itemValues" | "wikiPages">,
  /** The organization's language, as the run would use it. */
  defaultLanguage: UiLanguage = "en",
): Promise<PromptPreview | null> {
  const variables = usedTemplateVariables(template);
  const itemValues = await reads.itemValues(workItemId, itemFieldRefs(template, variables));
  if (!itemValues) return null;
  const values = { ...itemValues, ...cleanFormValues(clientValues) };
  values.field ??= targetValue(itemValues, template.targets?.[0] ?? template.target);
  const need = RELATED.filter((v) => variables.includes(v));
  const [context, related, wiki] = await Promise.all([
    reads.projectContext(),
    need.length > 0 ? reads.relatedContext(workItemId, need) : Promise.resolve({}),
    template.wikiPages?.length ? reads.wikiPages(template.wikiPages) : Promise.resolve(null),
  ]);
  const format: TemplateFormat = template.format ?? "text";
  const targets: CompleteTarget[] | undefined = template.targets?.map((ref) => ({ ref, name: ref }));
  const [system, user] = buildTemplateMessages({
    template,
    values,
    related: wiki?.text ? { ...related, wiki: wiki.text } : related,
    context,
    format,
    targets,
    defaultLanguage,
  }).map((m) => m.content);
  const chars = system.length + user.length;
  return { system, user, chars, approxTokens: Math.ceil(chars / 4) };
}
