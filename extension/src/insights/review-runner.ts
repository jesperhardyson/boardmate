import type { CompleteRequest, SseChunk } from "@boardmate/shared";
import { parseChecklist, type CheckItem } from "@boardmate/shared/src/template-output";

/** A custom review template (checklist) shown under Custom checks. */
export interface ReviewTemplateRef {
  id: string;
  title: string;
}

/**
 * Runs a custom review template in the Insights dialog. The dialog has no form, so
 * the engine reads the template's values from the work item (readItemValues). Errors are thrown.
 */
export async function runReviewTemplate(
  template: ReviewTemplateRef,
  ctx: { projectId: string; workItemId: number; type?: string; runnable: string[] },
  stream: (req: CompleteRequest) => AsyncIterable<SseChunk>,
): Promise<CheckItem[]> {
  let text = "";
  for await (const chunk of stream({
    projectId: ctx.projectId,
    workItemId: ctx.workItemId,
    feature: "review",
    fieldContent: "",
    templateId: template.id,
    values: {},
    readItemValues: true,
    ...(ctx.type ? { type: ctx.type } : {}),
    runnable: ctx.runnable,
  })) {
    if (chunk.type === "delta" && chunk.text) text += chunk.text;
    else if (chunk.type === "error") throw new Error(chunk.message ?? "the review failed");
  }
  return parseChecklist(text);
}
