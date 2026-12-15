import { tokenizeImages, type CompleteRequest, type Feature, type SseChunk } from "@boardmate/shared";
import { runFieldAction, type FieldRunChunk } from "./apply";
import { HTML_FIELD_TYPE } from "./panel-data";
import { targetsFor } from "./run-view";
import type { FieldActionTemplate } from "./field-actions";
import { htmlToText } from "../ui/html-to-text";

export interface RunTemplateArgs {
  templates: FieldActionTemplate[];
  refName: string;
  templateId?: string;
  signal: AbortSignal;
  projectId: string;
  workItemId: number;
  type?: string;
  /** Reads a field's value in the form (HTML or text, including unsaved changes). */
  readField: (refName: string) => Promise<string>;
  /** The form's field types per reference name (lowercase), for reading values as text. */
  fieldTypes: Map<string, number | undefined>;
  /** Where the suggestion comes from: the browser, with this user's AI connection (fields-local/LocalRunGate). */
  runComplete: (req: CompleteRequest, signal: AbortSignal) => AsyncIterable<SseChunk>;
}

/**
 * Runs a template from the work item panel (lazy chunk with the focus view, so the panel's startup script doesn't carry
 * the template engine): the form's values as text, the template's targets and the suggestion's stream.
 */
export function runTemplate(a: RunTemplateArgs): AsyncGenerator<FieldRunChunk> {
  const template = a.templates.find((t) => t.id === a.templateId && t.refName === a.refName);
  // The form's fields as plain text: HTML fields via htmlToText, string fields as they are.
  // A field of unknown type is converted to text only if it looks like HTML.
  // The target field's images become image markers.
  const readText = async (refName: string, images: boolean): Promise<string> => {
    const raw = await a.readField(refName);
    const type = a.fieldTypes.get(refName.toLowerCase());
    const html = type === undefined ? /<[a-z/!]/i.test(raw) : type === HTML_FIELD_TYPE;
    return html ? htmlToText(images ? tokenizeImages(raw) : raw) : raw;
  };
  return runFieldAction({
    // feature picks the built-in prompt when the engine finds no template.
    feature: (template?.feature as Feature | undefined) ?? "description",
    projectId: a.projectId,
    workItemId: a.workItemId,
    // A template that only shows text has no target field to read.
    readField: () => (a.refName ? a.readField(a.refName) : Promise.resolve("")),
    runComplete: a.runComplete,
    signal: a.signal,
    ...(a.type ? { type: a.type } : {}),
    ...(template
      ? { template: { id: template.id, target: a.refName, variables: template.variables, readText, targets: targetsFor(template) } }
      : {}),
  });
}
