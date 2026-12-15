import { compareText, isFieldRef, MAX_TEMPLATE_TARGETS, type Feature, type TemplateFormat } from "@boardmate/shared";
import type { StoredPromptTemplate } from "./template-store";
import { STANDARD_EDITOR_FIELDS, type ProjectField } from "../api/project-fields-client";
import { featureForField, fieldForFeature } from "../workitem/field-features";

// The template editor's form logic, shared by the drawer (TemplateDrawer) for project and organization templates.
// No components and no strings: only the form and the template it describes.

/** The field picker's value for "Other field (reference name)". */
export const CUSTOM = "__custom";

/** What the template does: writes one field, several fields or reviews without writing. */
export type Mode = "single" | "multi" | "review";

export interface FormState {
  id?: string;
  title: string;
  description: string;
  system: string;
  format: TemplateFormat;
  example: string;
  /** The reference name the template writes to, or CUSTOM with `customRef`. */
  target: string;
  customRef: string;
  mode: Mode;
  /** The reference names in several-fields mode, in the order they were chosen. */
  targets: string[];
  /** The types the template applies to; empty = all. */
  types: string[];
  /** Pinned wiki pages (step C), at most MAX_TEMPLATE_WIKI_PAGES. */
  wikiPages: string[];
  /** Copy of a standard template that only shows text: custom templates always write a field. */
  copiedTextOnly?: boolean;
  /** Copy of a standard template for certain types, where the project's types in them are unknown. */
  copiedTypesUnknown?: boolean;
}

/** What the editor is filled with on "Copy" of a standard template. */
export interface StandardCopy {
  title: string;
  description: string;
  system: string;
  example?: string;
  format: TemplateFormat;
  /** The standard field the template writes to; missing for templates that only show text. */
  target?: string;
  /** The project's types in the template's categories (empty = all types). */
  types: string[];
  /** The template applies to certain categories but none of the project's types are known in them: the copy then applies to all types. */
  typesUnknown: boolean;
}

/** Targets must be writable: html or string fields. */
export const isTargetable = (f: ProjectField) => f.type !== "other";

export interface FieldGroup {
  label: string;
  fields: ProjectField[];
}

/** The fields that exist in all the project's types first, then the rest per type. */
export function groupFields(fields: readonly ProjectField[], labels: { all: string; standard: string }): FieldGroup[] {
  const allTypes = [...new Set(fields.flatMap((f) => f.types))].sort(compareText);
  if (allTypes.length === 0) return [{ label: labels.standard, fields: [...fields] }];
  const inAll = (f: ProjectField) => allTypes.every((type) => f.types.includes(type));
  const groups: FieldGroup[] = [{ label: labels.all, fields: fields.filter(inAll) }];
  for (const type of allTypes) {
    groups.push({ label: type, fields: fields.filter((f) => !inAll(f) && f.types.includes(type)) });
  }
  return groups.filter((g) => g.fields.length > 0);
}

export function emptyForm(fields: readonly ProjectField[]): FormState {
  const first = fields.find(isTargetable);
  return {
    title: "",
    description: "",
    system: "",
    format: "text",
    example: "",
    target: first?.refName ?? CUSTOM,
    customRef: "",
    mode: "single",
    targets: [],
    types: [],
    wikiPages: [],
  };
}

/** The page's name from the reference (base64url of ["wikiId", "/path"]) when the list is missing. */
export function wikiTitleOf(ref: string): string {
  try {
    const b64 = ref.slice("wiki:".length).replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    const path = Array.isArray(parsed) && typeof parsed[1] === "string" ? parsed[1] : "";
    return path.split("/").filter(Boolean).pop() ?? ref;
  } catch {
    return ref;
  }
}

/** Review templates and checklists open as review, templates with targets as several fields. */
export function modeOf(t: StoredPromptTemplate): Mode {
  if (t.feature === "review" || t.format === "checklist") return "review";
  return t.targets && t.targets.length > 0 ? "multi" : "single";
}

export function toggleIn(list: string[], value: string, on: boolean): string[] {
  return on ? [...list.filter((x) => x !== value), value] : list.filter((x) => x !== value);
}

/** The form's tools for a field list: the target field, the lock to text and the template the form describes. */
export function formTools(fields: readonly ProjectField[]) {
  function findField(refName: string): ProjectField | undefined {
    const lower = refName.toLowerCase();
    return fields.find((f) => f.refName.toLowerCase() === lower);
  }

  /** The target field's reference name in the form, or "" if the free name is invalid. */
  function targetOf(f: FormState): string {
    if (f.target !== CUSTOM) return f.target;
    const ref = f.customRef.trim();
    return isFieldRef(ref) ? ref : "";
  }

  /** String fields only take plain text: the format is then locked to text. */
  function withTarget(f: FormState): FormState {
    return findField(targetOf(f))?.type === "string" ? { ...f, format: "text" } : f;
  }

  /** The picker's state for a reference name: the field in the list, otherwise the free name. */
  function targetState(ref: string): Pick<FormState, "target" | "customRef"> {
    const field = ref ? findField(ref) : undefined;
    return field && isTargetable(field) ? { target: field.refName, customRef: "" } : { target: CUSTOM, customRef: ref };
  }

  /** The form for a saved template. Old templates lack target: the field then follows from their feature. */
  function formOf(t: StoredPromptTemplate): FormState {
    const mode = modeOf(t);
    const base: FormState = {
      ...emptyForm(fields),
      id: t.id,
      title: t.title,
      description: t.description,
      system: t.system,
      format: mode === "review" ? "checklist" : t.format === "checklist" ? "text" : (t.format ?? "text"),
      example: t.example ?? "",
      mode,
      targets: t.targets ?? [],
      types: t.types ?? [],
      wikiPages: t.wikiPages ?? [],
    };
    return mode === "single" ? withTarget({ ...base, ...targetState(t.target ?? fieldForFeature(t.feature as Feature) ?? "") }) : base;
  }

  /** Switches mode; review locks the format to checklist. */
  function withMode(f: FormState, mode: Mode): FormState {
    const format: TemplateFormat = mode === "review" ? "checklist" : f.format === "checklist" ? "text" : f.format;
    const next = { ...f, mode, format };
    return mode === "single" ? withTarget(next) : next;
  }

  /** Is the format locked (review or a string field among the targets)? */
  function formatLocked(f: FormState): boolean {
    return (
      f.mode === "review" ||
      (f.mode === "single" && findField(targetOf(f))?.type === "string") ||
      (f.mode === "multi" && f.targets.some((ref) => findField(ref)?.type === "string"))
    );
  }

  /** The template the form describes, or null if it can't be saved yet. */
  function templateOf(f: FormState, id: string): StoredPromptTemplate | null {
    if (!f.title.trim() || !f.system.trim()) return null;
    const example = f.example.trim();
    const common = {
      id,
      title: f.title,
      description: f.description,
      system: f.system,
      ...(example ? { example: f.example } : {}),
      ...(f.types.length > 0 ? { types: f.types } : {}),
      ...(f.wikiPages.length > 0 ? { wikiPages: f.wikiPages } : {}),
    };
    if (f.mode === "review") return { ...common, feature: "review", format: "checklist" };
    if (f.mode === "multi") {
      if (f.targets.length < 2 || f.targets.length > MAX_TEMPLATE_TARGETS) return null;
      // One string field is enough for all sections to become text (as in the engine).
      const anyString = f.targets.some((ref) => findField(ref)?.type === "string");
      return { ...common, feature: "writing-mode", format: anyString ? "text" : f.format, targets: f.targets };
    }
    const target = targetOf(f);
    if (!target) return null;
    return {
      ...common,
      // feature is kept for usage stats and old clients. A field without its own
      // feature (for example Custom.*) counts as writing mode, which old clients don't show as a template.
      feature: featureForField(findField(target)?.refName ?? target) ?? "writing-mode",
      format: findField(target)?.type === "string" ? "text" : f.format,
      target,
    };
  }

  return { findField, targetOf, withTarget, targetState, formOf, withMode, formatLocked, templateOf };
}

/** The example template's first target: the description. */
export const EXAMPLE_TARGET = STANDARD_EDITOR_FIELDS[0]!.refName;
