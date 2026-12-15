import { INSIGHTS_CHECKS, type CheckKind, type InsightsCheckId, type InsightsSettings } from "@boardmate/shared/src/insights";
import { CHECK_LABELS } from "../i18n/en-insights";
import { t } from "../i18n/en-settings-panels";
import { TypeDot } from "./TypeDot";
import { SectionSkeleton } from "../ui/SectionSkeleton";

export interface InsightsPanelProps {
  value: InsightsSettings;
  onChange: (v: InsightsSettings) => void;
  /** The project's types; undefined = loading, null = couldn't be read (then all types apply). */
  types: readonly string[] | null | undefined;
  /** Type name → color (#rrggbb). */
  colors: Readonly<Record<string, string>>;
}

/** The Insights panel (lazy): on/off, the checks in two columns and the types as selectable chips. Saved with the save bar. */
export function InsightsPanel({ value, onChange, types, colors }: InsightsPanelProps) {
  const toggleCheck = (id: InsightsCheckId, on: boolean) =>
    onChange({ ...value, checks: on ? [...value.checks.filter((c) => c !== id), id] : value.checks.filter((c) => c !== id) });

  const column = (kind: CheckKind, label: string) => (
    <fieldset className="ps-col">
      <legend className="ps-label">{label}</legend>
      {INSIGHTS_CHECKS.filter((c) => c.kind === kind).map((c) => (
        <label key={c.id} className="ps-check">
          <input type="checkbox" checked={value.checks.includes(c.id)} onChange={(e) => toggleCheck(c.id, e.currentTarget.checked)} />
          <span>{CHECK_LABELS[c.id]}</span>
        </label>
      ))}
    </fieldset>
  );

  // All types (null) show as all selected; saved types that no longer exist are shown too, so they can be deselected.
  const all = types ? [...types, ...(value.types ?? []).filter((x) => !types.includes(x))] : [];
  const chosen = new Set(value.types ?? types ?? []);
  const toggleType = (type: string) => {
    const next = new Set(chosen);
    if (next.has(type)) next.delete(type);
    else next.add(type);
    const list = all.filter((x) => next.has(x));
    // All the project's types selected is saved as null: new types are then included too.
    onChange({ ...value, types: types && types.every((x) => next.has(x)) ? null : list });
  };

  return (
    <div className="ps-stack">
      <label className="ps-check">
        <input type="checkbox" checked={value.enabled} onChange={(e) => onChange({ ...value, enabled: e.currentTarget.checked })} />
        <span>{t("insights.enabled")}</span>
      </label>
      <p className="ps-muted">{t("insights.hint")}</p>
      <div className="ps-cols">
        {column("rule", t("insights.rules"))}
        {column("ai", t("insights.ai"))}
      </div>
      <div className="ps-stack-sm" role="group" aria-labelledby="ps-insights-types">
        <span className="ps-label" id="ps-insights-types">
          {t("insights.types")}
        </span>
        {types === undefined ? (
          <SectionSkeleton label={t("insights.typesLoading")} />
        ) : types === null ? (
          <p className="ps-muted">{t("insights.typesFailed")}</p>
        ) : (
          <>
            <div className="ps-chips">
              {all.map((type) => {
                const on = chosen.has(type);
                return (
                  <button key={type} type="button" className={`ps-chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => toggleType(type)}>
                    <TypeDot color={colors[type]} />
                    {on && <span aria-hidden="true">✓ </span>}
                    {type}
                  </button>
                );
              })}
            </div>
            <p className="ps-muted">{t("insights.typesHint")}</p>
          </>
        )}
      </div>
    </div>
  );
}
