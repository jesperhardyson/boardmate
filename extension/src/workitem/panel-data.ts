import { resolveRole, roleForStandardTarget, type FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import type { FieldInfo } from "@boardmate/shared/src/custom-fields";
import { templateAppliesToType } from "@boardmate/shared/src/template-output";
import { standardAppliesToCategory } from "@boardmate/shared/src/standard-templates";
import { NON_TARGET_FIELDS, templateVariables, type Feature, type TemplateFormat, type UsedVariables } from "@boardmate/shared";
import type { PromptLibraryTemplate } from "../prompts/PromptLibrary";
import { STANDARD_TEMPLATES } from "../prompts/standard-templates";
import type { FieldActionTemplate } from "./field-actions";
import type { TargetKind } from "./apply";
import { fieldForFeature } from "./field-features";

interface RawTemplate {
  id: string;
  feature: string;
  title: string;
  description: string;
  system?: string;
  format?: TemplateFormat;
  example?: string;
  target?: string;
  types?: string[];
  targets?: string[];
  /** Standard templates: fallback target when `target` is missing on the type. */
  fallbackTarget?: string;
  /** Standard templates: the ADO categories the template applies to; missing = all types. */
  categories?: readonly string[];
  /** Standard templates: the variables come from the metadata (the panel has no instruction to interpret). */
  variables?: UsedVariables;
}

/** A template the panel can run: display data plus what controls input and writing. */
export type PanelTemplate = PromptLibraryTemplate & Omit<RawTemplate, keyof PromptLibraryTemplate>;

/** A field in the form, as the form service's getFields() returns it. */
export interface FormField {
  referenceName: string;
  name?: string;
  /** ADO:s FieldType; 4 = Html. */
  type?: number;
  /** The form service's flags: identity fields and picklists don't take free text. */
  isIdentity?: boolean;
  isPicklist?: boolean;
}

/** ADO's FieldType as numbers, so the SDK's enum isn't pulled into the bundle. */
export const HTML_FIELD_TYPE = 4;
const STRING_FIELD_TYPE = 0;
const PLAIN_TEXT_FIELD_TYPE = 3;

/** Everything the field panel reads from storage — injected so loading can be tested. */
export interface PanelStaticDeps {
  listOrgTemplates(): Promise<RawTemplate[]>;
  listProjectTemplates(): Promise<RawTemplate[]>;
  loadHiddenOrgTemplateIds(): Promise<string[]>;
  /** The project's context text (the same that /complete reads into the prompt). */
  loadProjectContext(): Promise<string>;
  /** The field mapping's roles (the project settings' Fields tab). Missing or error → the suggestions apply. */
  loadFieldRoles?(): Promise<FieldRoleMapping>;
}

export interface PanelStatic {
  /** All templates in display order (standard, org, project), not yet filtered on the work item's fields. */
  templates: PanelTemplate[];
  /** Does the project have a context? Only for the "Project context on" badge. */
  hasProjectContext: boolean;
  /** The admin's role mapping; null = missing (the suggestions apply). */
  fieldRoles: FieldRoleMapping | null;
}

/**
 * What doesn't depend on which work item is shown. Loaded once per iframe,
 * with all fetches in the same network round (the panel used to wait for
 * settings → form → templates in sequence).
 */
export async function loadPanelStatic(deps: PanelStaticDeps): Promise<PanelStatic> {
  const [org, project, hiddenIds, context, fieldRoles] = await Promise.all([
    deps.listOrgTemplates(),
    deps.listProjectTemplates(),
    deps.loadHiddenOrgTemplateIds(),
    // The badge is purely informational: a failed read must never take down the panel.
    deps.loadProjectContext().catch(() => ""),
    // The roles are an improvement: an error gives the suggestions, never a broken panel.
    deps.loadFieldRoles ? deps.loadFieldRoles().catch(() => null) : Promise.resolve(null),
  ]);
  // The same list hides organization templates and standard templates for the project.
  const hidden = new Set(hiddenIds);
  return {
    hasProjectContext: context.trim() !== "",
    fieldRoles,
    templates: [
      ...STANDARD_TEMPLATES.filter((t) => !hidden.has(t.id)),
      ...org.filter((t) => !hidden.has(t.id)).map((t) => ({ ...t, provenance: "org" as const })),
      ...project.map((t) => ({ ...t, provenance: "project" as const })),
    ],
  };
}

/** The target field's kind from the form's field type; unknown type → undefined (written escaped).
 * null: the field doesn't take the model's text (number, date, identity, path, history …). */
function targetKind(field: FormField): TargetKind | undefined | null {
  // Workflow fields, picklists and identity fields are never written by a template.
  if (field.isIdentity || field.isPicklist || NON_TARGET_FIELDS.has(field.referenceName.toLowerCase())) return null;
  switch (field.type) {
    case undefined:
      return undefined;
    case HTML_FIELD_TYPE:
      return "html";
    case PLAIN_TEXT_FIELD_TYPE:
      return "text";
    case STRING_FIELD_TYPE:
      return "line";
    default:
      return null;
  }
}


/** What the type-pair reader says about the project's types. */
export interface TypeInfo {
  /** Type name → ADO category; null = unknown (only standard templates for all types are shown). */
  typeCategories: Record<string, string> | null;
  /** The whole standard catalog can run. */
  standardTemplates: boolean;
}

/**
 * Reads the type info without the panel waiting long: error or over `timeoutMs` → null
 * (the panel shows with the standard templates that always work, and the next work item tries again).
 */
export async function loadTypeInfo(
  load: () => Promise<{ typeCategories?: Record<string, string>; standardTemplates?: true }>,
  timeoutMs: number,
): Promise<TypeInfo | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    const info = await Promise.race([
      load().then((r) => ({ typeCategories: r.typeCategories ?? null, standardTemplates: r.standardTemplates === true })),
      timeout,
    ]);
    return info;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The standard templates that run without the per-type catalog. */
const LEGACY_STANDARD_IDS: ReadonlySet<string> = new Set([
  "default-description",
  "default-acceptance",
  "default-repro",
  "default-summary",
]);

/**
 * Without the catalog flag (the type info couldn't be read) only the original standard templates are shown: the
 * per-type templates need the type's category to pick the right one.
 */
export function withRunnableStandards(templates: PanelTemplate[], info: TypeInfo | null): PanelTemplate[] {
  if (info?.standardTemplates) return templates;
  return templates.filter((t) => t.provenance !== "standard" || LEGACY_STANDARD_IDS.has(t.id));
}

/** The type's category from the map (type names are case-insensitive in ADO); unknown → null. */
export function categoryOf(typeCategories: Record<string, string> | null, type: string | undefined): string | null {
  if (!typeCategories || !type) return null;
  const want = type.toLowerCase();
  return Object.entries(typeCategories).find(([t]) => t.toLowerCase() === want)?.[1] ?? null;
}

/**
 * The templates that can run on this particular work item: those whose target field is among
 * the type's fields. The target is the template's `target`, otherwise the field for its
 * `feature` (old templates). The type's name doesn't matter.
 */
export function templatesForFields(
  templates: PanelTemplate[],
  fields: FormField[],
  roles?: { type: string; mapping: FieldRoleMapping | null; category?: string | null },
): FieldActionTemplate[] {
  // Reference names are case-insensitive in ADO.
  const byRef = new Map(fields.map((f) => [f.referenceName.toLowerCase(), f]));
  // The field mapping: the form's fields as FieldInfo (the text roles require html).
  const infos: FieldInfo[] = fields.map((f) => ({
    refName: f.referenceName,
    name: f.name ?? f.referenceName,
    kind: f.type === HTML_FIELD_TYPE ? "html" : null,
  }));
  /** The target field as a writable field, or null. */
  const writable = (ref: string) => {
    const field = byRef.get(ref.toLowerCase());
    const kind = field ? targetKind(field) : null;
    return field && kind !== null ? { field, kind } : null;
  };
  /** A standard target: a role's standard field goes via the role (custom field, or none for the type). */
  const standardTarget = (target: string | undefined): string | null => {
    if (!target) return null;
    const role = roles ? roleForStandardTarget(target) : null;
    if (!role || !roles) return target;
    return resolveRole(role, roles.type, infos, roles.mapping)?.ref ?? null;
  };
  const result: FieldActionTemplate[] = [];
  for (const t of templates) {
    // Review templates never write; they are shown under Review (reviewTemplatesFor).
    if (t.format === "checklist") continue;
    // The type filter: templates with types only on those types.
    if (roles && !templateAppliesToType(t, roles.type)) continue;
    const variables = t.variables ?? templateVariables(t.system ?? "", t.example ?? "");
    if (t.provenance === "standard") {
      // Standard templates per category; unknown type or category → only the ones for all types.
      if (!standardAppliesToCategory(t, roles?.category)) continue;
      if (!t.target) {
        // Text only: no field is written, the response is shown with Copy.
        result.push({ ...t, feature: t.feature as Feature, refName: "", targetKind: "text", format: "text", textOnly: true, variables });
        continue;
      }
    }
    if (t.targets && t.targets.length >= 2) {
      // Several targets: all must exist and be writable on the type, otherwise no template.
      const found = t.targets.map(writable);
      if (found.some((f) => f === null)) continue;
      const targets = found.map((f) => ({ refName: f!.field.referenceName, fieldLabel: f!.field.name, targetKind: f!.kind }));
      result.push({
        ...t,
        feature: t.feature as Feature,
        refName: targets[0].refName,
        fieldLabel: targets[0].fieldLabel,
        targetKind: targets[0].targetKind,
        targetFields: targets,
        variables,
      });
      continue;
    }
    // feature comes from our own storage (Extension Data), not from
    // external/untrusted input — safe to treat as Feature here.
    const feature = t.feature as Feature;
    // The standard templates' targets follow the roles (custom field, or no template for the type); if
    // the main target isn't on the type, the fallback target is tried.
    const candidates =
      t.provenance === "standard" ? [standardTarget(t.target), standardTarget(t.fallbackTarget)] : [t.target ?? fieldForFeature(feature)];
    const found = candidates.map((ref) => (ref ? writable(ref) : null)).find((f) => f !== null);
    if (!found) continue;
    result.push({
      ...t,
      feature,
      refName: found.field.referenceName,
      fieldLabel: found.field.name,
      targetKind: found.kind,
      variables,
    });
  }
  return result;
}

/** The review templates (format checklist) that apply to the work item's type. They never write. */
export function reviewTemplatesFor(templates: PanelTemplate[], type: string | undefined): PanelTemplate[] {
  return templates.filter((t) => t.format === "checklist" && (type === undefined || templateAppliesToType(t, type)));
}
