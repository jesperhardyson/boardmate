import type { Feature } from "@boardmate/shared";
import { fieldForFeature } from "../workitem/field-features";
import { fieldTitle, hasFieldName } from "../i18n/en-field-names";
import { t as tr } from "../i18n/en-panel";
import { BugIcon, CheckboxIcon, ContextIcon, FieldIcon, TitleIcon } from "../ui/icons";

/** The field's visual kind: controls icon and tone (CSS `.fp-icon[data-kind]`). */
export type FieldKind = "desc" | "ac" | "title" | "repro" | "other";

const KIND_BY_REF: Record<string, FieldKind> = {
  "System.Description": "desc",
  "Microsoft.VSTS.Common.AcceptanceCriteria": "ac",
  "System.Title": "title",
  "Microsoft.VSTS.TCM.ReproSteps": "repro",
};

export interface FieldOf {
  feature: string;
  refName?: string;
  /** The field's name in the form (for example, a custom field), when known. */
  fieldLabel?: string;
  /** The template only shows text and writes no field. */
  textOnly?: boolean;
}

/** The field's reference name: the template's own, otherwise the field its feature writes to. */
export function fieldRef(t: FieldOf): string | undefined {
  return t.refName ?? fieldForFeature(t.feature as Feature) ?? undefined;
}

/** Unknown and custom fields get the neutral icon (process agnostic). */
export function fieldKind(t: FieldOf): FieldKind {
  const ref = fieldRef(t);
  return (ref && Object.hasOwn(KIND_BY_REF, ref) ? KIND_BY_REF[ref] : undefined) ?? "other";
}

/** Readable field name: the display name if there is one, otherwise the form's name, otherwise the feature name. */
export function fieldName(t: FieldOf): string {
  if (t.textOnly) return tr("panel.textOnly");
  const ref = fieldRef(t);
  return ref && hasFieldName(ref) ? fieldTitle(ref) : (t.fieldLabel ?? t.feature);
}

const ICONS: Record<FieldKind, typeof FieldIcon> = {
  desc: ContextIcon,
  ac: CheckboxIcon,
  title: TitleIcon,
  repro: BugIcon,
  other: FieldIcon,
};

/** The 32×32 icon tile, tinted by field. Pure decoration: hidden from screen readers. */
export function FieldKindIcon({ kind }: { kind: FieldKind }) {
  const Icon = ICONS[kind];
  return (
    <span className="fp-icon" data-kind={kind} aria-hidden="true">
      <Icon />
    </span>
  );
}
