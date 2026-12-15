import type { TypePair } from "@boardmate/shared";
import { MAX_SUGGESTION_CHOICES } from "@boardmate/shared/src/childgen-settings";
import { fill, t } from "../i18n/en-settings-panels";
import { pairKey, type GeneratorSettings } from "./drafts";
import { InfoNote } from "./InfoNote";
import { TypeDot } from "./TypeDot";

export interface GeneratorPanelProps {
  value: GeneratorSettings;
  onChange: (v: GeneratorSettings) => void;
  /** The project's type pairs from the backlog levels. */
  discovered: readonly TypePair[];
  colors: Readonly<Record<string, string>>;
  /** `backlog` from the type-pair reader (untrusted, checked here); missing when it couldn't be read. */
  backlog?: unknown;
}

const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && s !== "") : []);

/** Concrete explanations for why a type is missing: hidden levels and bug behavior. Invalid parts are skipped. */
export function backlogHints(raw: unknown): string[] {
  if (!raw || typeof raw !== "object") return [];
  const o = raw as { hidden?: unknown; bugsBehavior?: unknown; bugTypes?: unknown };
  const hints: string[] = [];
  for (const h of Array.isArray(o.hidden) ? o.hidden : []) {
    const level = (h as { level?: unknown })?.level;
    const types = strings((h as { types?: unknown })?.types);
    if (typeof level === "string" && level && types.length) hints.push(fill(t("gen.hiddenLevel"), { types: types.join(", "), level }));
  }
  const bugs = strings(o.bugTypes).join(", ");
  if (bugs && o.bugsBehavior === "asTasks") hints.push(fill(t("gen.bugsAsTasks"), { types: bugs }));
  if (bugs && o.bugsBehavior === "off") hints.push(fill(t("gen.bugsOff"), { types: bugs }));
  return hints;
}

/** The pairs grouped by parent type, in the order the types first appear. */
function byParent(pairs: readonly TypePair[]): [string, TypePair[]][] {
  const groups = new Map<string, TypePair[]>();
  for (const p of pairs) groups.set(p.parentType, [...(groups.get(p.parentType) ?? []), p]);
  return [...groups];
}

function Arrow() {
  return (
    <svg className="ps-pair-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/**
 * The Break down work item panel (lazy, S8): one row per parent type with the child types as toggle pills,
 * the project's choices for suggestions (count, inherit area and sprint) as two cards, and why a type may be
 * missing in an info box. Break down reads the choices itself.
 */
export function GeneratorPanel({ value, onChange, discovered, colors, backlog }: GeneratorPanelProps) {
  const on = new Set(value.pairs.map(pairKey));
  const toggle = (pair: TypePair, checked: boolean) =>
    onChange({
      ...value,
      pairs: checked ? [...value.pairs.filter((p) => pairKey(p) !== pairKey(pair)), pair] : value.pairs.filter((p) => pairKey(p) !== pairKey(pair)),
    });

  return (
    <div className="ps-stack">
      <p className="ps-lead">{t("gen.intro")}</p>

      {discovered.length === 0 ? (
        <p className="dt-note">{t("gen.none")}</p>
      ) : (
        <div className="ps-stack-sm">
          <div className="ps-pair-tools">
            <button type="button" className="btn-link" onClick={() => onChange({ ...value, pairs: [...discovered] })}>
              {t("gen.allOn")}
            </button>
            <button type="button" className="btn-link" onClick={() => onChange({ ...value, pairs: [] })}>
              {t("gen.allOff")}
            </button>
          </div>
          {byParent(discovered).map(([parent, pairs]) => {
            const headId = `ps-gen-${parent.replace(/\W+/g, "-")}`;
            return (
              <div key={parent} className="ps-pair-row" role="group" aria-labelledby={headId}>
                <span className="ps-pair-parent">
                  <TypeDot color={colors[parent]} />
                  <strong id={headId}>{parent}</strong>
                </span>
                <Arrow />
                <span className="ps-pair-kids">
                  {pairs.map((pair) => {
                    const checked = on.has(pairKey(pair));
                    return (
                      <button key={pairKey(pair)} type="button" className="ps-pair" aria-pressed={checked} onClick={() => toggle(pair, !checked)}>
                        <span className="ps-pair-box" aria-hidden="true" />
                        {pair.childType}
                        <span className="ps-pair-rel">{t(pair.relation === "tests" ? "gen.tests" : "gen.child")}</span>
                      </button>
                    );
                  })}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="ps-settings-grid">
        <label className="ps-setting ps-setting-select">
          <span>{t("gen.max")}</span>
          <select
            value={String(value.maxSuggestions)}
            onChange={(e) => onChange({ ...value, maxSuggestions: Number((e.currentTarget as HTMLSelectElement).value) })}
          >
            {[...new Set([...MAX_SUGGESTION_CHOICES, value.maxSuggestions])].sort((a, b) => a - b).map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="ps-setting ps-check">
          <input type="checkbox" checked={value.inheritPaths} onChange={(e) => onChange({ ...value, inheritPaths: e.currentTarget.checked })} />
          <span>
            <strong>{t("gen.inherit")}</strong>
            <span className="ps-desc">{t("gen.inheritHint")}</span>
          </span>
        </label>
      </div>

      <InfoNote>
        {backlogHints(backlog).map((hint) => (
          <p key={hint}>{hint}</p>
        ))}
        <p>{t("gen.pairsHint")}</p>
        <p>{t("gen.missing")}</p>
      </InfoNote>
    </div>
  );
}
