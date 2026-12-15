import {
  FIELD_PREFIX,
  FORM_VARIABLE_FIELDS,
  MAX_TITLE_LENGTH,
  MAX_VARIABLE_CHARS,
  placeImages,
  STANDARD_BLOCK,
  toFieldValue,
  type CompleteRequest,
  type CompleteTarget,
  type Feature,
  type SseChunk,
  type TemplateFormat,
  type UsedVariables,
} from "@boardmate/shared";
import { t } from "../i18n/en";

/** The field panel's stream: the engine's chunks, plus a local notice (for example the guidance
 * for an empty field) that's shown as a message and can never be written to the field. */
export type FieldRunChunk = SseChunk | { type: "notice"; text: string };

export interface FieldWriter {
  setFieldValue(referenceName: string, value: string): Promise<void>;
}

/** The target field's kind per the form: HTML fields take all formats; multi-line text
 * (PlainText) and single-line string (String) only plain text. If missing (unknown type)
 * the text is written escaped as HTML — never raw HTML. */
export type TargetKind = "html" | "text" | "line";

export { formValueText } from "./form-value";

// The field ↔ Feature map is its own module, so the panel's startup script (the template list) gets it without the
// write path's sanitizer and image code (the lazy run view's).
export { featureForField, fieldForFeature } from "./field-features";

/**
 * The value written to the field. HTML fields get the template's format via
 * `toFieldValue` (text → `textToHtml`, list → `<ul>`, formatted → the allowlist).
 * String fields only take plain text: the engine forces format text only when it
 * knows the field type, so the client locks it too.
 */
export function fieldValueFor(text: string, format: TemplateFormat = "text", kind?: TargetKind): string {
  // Image markers stay in the HTML value until
  // the write (placeImages); string and text fields can't hold images, so they're removed.
  // Single-line field: line breaks and whitespace become one space.
  // ADO's string fields (for example the title) take at most MAX_TITLE_LENGTH characters; longer is refused on save.
  if (kind === "line") return dropImageTokens(text).replace(/\s+/g, " ").trim().slice(0, MAX_TITLE_LENGTH);
  if (kind === "text") return dropImageTokens(text).trim();
  return toFieldValue(kind === "html" ? format : "text", text);
}

/** Removes all image markers (no images to place). */
export const dropImageTokens = (value: string): string => placeImages(value, "").html;

/** `current`: the field's current value, whose images replace the markers; without it the markers are removed. */
export function applyToField(
  writer: FieldWriter,
  fieldRefName: string,
  text: string,
  format?: TemplateFormat,
  kind?: TargetKind,
  current = "",
): Promise<void> {
  return writer.setFieldValue(fieldRefName, placeImages(fieldValueFor(text, format, kind), current).html);
}

/** Empty field for a field feature → guide to writing mode instead of empty context. */
export function shouldPromptWritingMode(fieldContent: string, feature: Feature): boolean {
  return feature !== "writing-mode" && fieldContent.trim().length === 0;
}

/** One run of a template: the target field, the template's variables and how the form's fields are read as text. */
export interface TemplateRun {
  id: string;
  target: string;
  variables: UsedVariables;
  /** Several targets with display names (two or more). The names only go into the input. */
  targets?: CompleteTarget[];
  /** Review: ids of templates the checklist may suggest. */
  runnable?: string[];
  /** Reads a form field as plain text (HTML fields via htmlToText). `images`: the images become
   * image markers (only the target field — only its images can be put back). */
  readText: (refName: string, images: boolean) => Promise<string>;
}

/**
 * The form values for the template's used variables, and only those. Keys are
 * the variable name or the field prefix plus `<ref>`. Parent, children, comments and
 * project context are fetched by the engine itself. Without variables: the standard input.
 */
export async function templateValues(run: TemplateRun): Promise<Record<string, string>> {
  const { variables, target } = run;
  // {{wiki}} is read by the engine; on its own (like project context) it gives the standard input.
  const fixed = variables.fixed.filter((v) => v !== "project_context" && v !== "wiki");
  const names = fixed.length > 0 || variables.fields.length > 0 ? fixed : STANDARD_BLOCK;
  const wanted: [key: string, ref: string, cap: number][] = [];
  for (const name of names) {
    // The target field is today's input and is capped by the engine (as fieldContent).
    if (name === "field") wanted.push([name, target, Infinity]);
    else if (Object.hasOwn(FORM_VARIABLE_FIELDS, name)) {
      wanted.push([name, FORM_VARIABLE_FIELDS[name as keyof typeof FORM_VARIABLE_FIELDS], MAX_VARIABLE_CHARS]);
    }
  }
  for (const ref of variables.fields) wanted.push([FIELD_PREFIX + ref, ref, MAX_VARIABLE_CHARS]);
  const read = await Promise.all(
    wanted.map(([, ref, cap]) =>
      run.readText(ref, ref.toLowerCase() === target.toLowerCase()).then(
        (value) => value.slice(0, cap),
        // An unknown or unreadable field gives an empty string.
        () => "",
      ),
    ),
  );
  return Object.fromEntries(wanted.map(([key], i) => [key, read[i]]));
}

export interface RunFieldActionArgs {
  feature: Feature;
  projectId: string;
  workItemId: number;
  /** Reads the field's CURRENT value from the form at call time. */
  readField: () => Promise<string>;
  runComplete: (req: CompleteRequest, signal: AbortSignal) => AsyncIterable<SseChunk>;
  signal: AbortSignal;
  /** The work item's type, for the engine's type filter. */
  type?: string;
  /** The selected template. If missing, writing mode's rules apply (empty field → notice). */
  template?: TemplateRun;
}

/**
 * Reads the field's actual content and sends it to the engine. A template always
 * gets its input and runs even on an empty field; without a template
 * an empty field guides to writing mode without calling the AI.
 */
export async function* runFieldAction(args: RunFieldActionArgs): AsyncGenerator<FieldRunChunk> {
  const current = await args.readField();
  if (!args.template && shouldPromptWritingMode(current, args.feature)) {
    yield { type: "notice", text: t("writing.empty") };
    yield { type: "done" };
    return;
  }
  const req: CompleteRequest = {
    projectId: args.projectId,
    workItemId: args.workItemId,
    feature: args.feature,
    fieldContent: current,
    ...(args.type ? { type: args.type } : {}),
    ...(args.template
      ? {
          templateId: args.template.id,
          // A review has no target field: an empty target isn't sent (the engine requires a reference name).
          ...(args.template.target ? { target: args.template.target } : {}),
          values: await templateValues(args.template),
          ...(args.template.targets && args.template.targets.length >= 2 ? { targets: args.template.targets } : {}),
          ...(args.template.runnable ? { runnable: args.template.runnable } : {}),
        }
      : {}),
  };
  yield* args.runComplete(req, args.signal);
}
