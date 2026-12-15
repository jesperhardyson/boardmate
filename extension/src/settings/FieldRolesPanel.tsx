import { useEffect, useRef, useState } from "preact/hooks";
import { FIELD_ROLES, type FieldRole, type FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import type { FieldRoleRow } from "../api/field-roles-client";
import { fill, t, type PanelsStringKey } from "../i18n/en-settings-panels";
import { TypeDot } from "./TypeDot";
import { InfoNote } from "./InfoNote";
import { SectionSkeleton } from "../ui/SectionSkeleton";

export interface FieldRolesPanelProps {
  /** The table from /ai/field-roles; undefined = loading, null = couldn't be read. */
  rows: readonly FieldRoleRow[] | null | undefined;
  mapping: FieldRoleMapping;
  onChange: (m: FieldRoleMapping) => void;
  colors: Readonly<Record<string, string>>;
}

const NONE = "__none";
const SUGGESTED = "";

const roleName = (role: FieldRole) => t(`fields.role.${role}` as PanelsStringKey);

interface Cell {
  kind: "suggested" | "own" | "missing";
  text: string;
}

function cellOf(row: FieldRoleRow, role: FieldRole, mapping: FieldRoleMapping): Cell {
  const c = row.roles[role];
  const name = (ref: string) => c.candidates.find((x) => x.ref === ref)?.name ?? ref;
  const entry = mapping[row.type];
  if (entry && Object.hasOwn(entry, role)) {
    const v = entry[role];
    return { kind: "own", text: v === null || v === undefined ? t("fields.noneOption") : name(v) };
  }
  if (c.suggested) return { kind: "suggested", text: name(c.suggested.ref) };
  return c.candidates.length === 0 ? { kind: "missing", text: "—" } : { kind: "suggested", text: t("fields.noneOption") };
}

/**
 * The Fields and roles panel (lazy): a card per backlog type with its roles; ADO's hidden types are behind
 * "Show all types". Each field opens the field picker (another
 * field of the right kind, None, or the suggestion). Only deviations from the suggestion are saved, with the save bar.
 * Display names are shown, never reference names.
 */
export function FieldRolesPanel({ rows, mapping, onChange, colors }: FieldRolesPanelProps) {
  const [picking, setPicking] = useState<{ type: string; role: FieldRole } | null>(null);
  const [showAll, setShowAll] = useState(false);

  if (rows === undefined) return <SectionSkeleton label={t("fields.loading")} />;
  if (rows === null) return <p className="dt-note">{t("fields.loadFailed")}</p>;

  const setValue = (type: string, role: FieldRole, v: string) => {
    const entry = { ...(mapping[type] ?? {}) };
    if (v === SUGGESTED) delete entry[role];
    else entry[role] = v === NONE ? null : v;
    const next = { ...mapping };
    if (Object.keys(entry).length === 0) delete next[type];
    else next[type] = entry;
    onChange(next);
  };
  const reset = (type: string) => {
    const next = { ...mapping };
    delete next[type];
    onChange(next);
  };
  // ADO's hidden types (Code Review, Feedback, Shared Steps, Test Plan …) are rarely mapped: behind a toggle.
  const hiddenCount = rows.filter((r) => r.hidden).length;
  const shown = showAll ? rows : rows.filter((r) => !r.hidden);

  return (
    <div className="ps-stack">
      <InfoNote>{t("fields.intro")}</InfoNote>
      <div className="ps-legend" aria-hidden="true">
        <span>
          <span className="ps-dot" /> {t("fields.legendSuggested")}
        </span>
        <span>
          <span className="ps-dot is-own" /> {t("fields.legendOwn")}
        </span>
        <span>{t("fields.legendNone")}</span>
      </div>
      <div className="ps-type-grid">
        {shown.map((row) => {
          const headingId = `ps-type-${row.type.replace(/\W+/g, "-")}`;
          const own = !!mapping[row.type];
          return (
            <section key={row.type} role="group" aria-labelledby={headingId} className="ps-type-card">
              <div className="ps-type-card-head">
                <h3 id={headingId}>
                  <TypeDot color={colors[row.type]} />
                  {row.type}
                </h3>
                <span className={`ps-type-state${own ? " is-own" : ""}`}>{t(own ? "fields.stateOwn" : "fields.stateSuggested")}</span>
                <button
                  type="button"
                  className="btn-link"
                  disabled={!own}
                  aria-label={fill(t("fields.resetLabel"), { type: row.type })}
                  onClick={() => reset(row.type)}
                >
                  {t("fields.reset")}
                </button>
              </div>
              <dl className="ps-type-roles">
                {FIELD_ROLES.map((role) => {
                  const cell = cellOf(row, role, mapping);
                  const open = picking?.type === row.type && picking.role === role;
                  return (
                    <div key={role}>
                      <dt>{roleName(role)}</dt>
                      <dd>
                        {cell.kind === "missing" ? (
                          <span className="ps-cell is-missing">—</span>
                        ) : (
                          <FieldCell
                            row={row}
                            role={role}
                            cell={cell}
                            open={open}
                            value={mapping[row.type] && Object.hasOwn(mapping[row.type]!, role) ? (mapping[row.type]![role] ?? NONE) : SUGGESTED}
                            onOpen={() => setPicking({ type: row.type, role })}
                            onClose={() => setPicking(null)}
                            onPick={(v) => {
                              setValue(row.type, role, v);
                              setPicking(null);
                            }}
                          />
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          );
        })}
      </div>
      {hiddenCount > 0 && (
        <button type="button" className="btn-link ps-show-all" aria-pressed={showAll} onClick={() => setShowAll((v) => !v)}>
          {fill(t("fields.showAll"), { n: hiddenCount })}
        </button>
      )}
      <p className="ps-muted">{t("fields.hint")}</p>
    </div>
  );
}

interface FieldCellProps {
  row: FieldRoleRow;
  role: FieldRole;
  cell: Cell;
  open: boolean;
  value: string;
  onOpen: () => void;
  onClose: () => void;
  onPick: (v: string) => void;
}

/** A cell: the button shows the field and opens the picker (a plain select, focus moves there; Escape closes). */
function FieldCell({ row, role, cell, open, value, onOpen, onClose, onPick }: FieldCellProps) {
  const button = useRef<HTMLButtonElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) select.current?.focus();
    else if (wasOpen.current) button.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const c = row.roles[role];
  const suggestedName = c.suggested ? (c.candidates.find((x) => x.ref === c.suggested!.ref)?.name ?? c.suggested.ref) : null;
  const title = fill(t("fields.pickerTitle"), { role: roleName(role), type: row.type });
  const pickerId = `ps-pick-${row.type.replace(/\W+/g, "-")}-${role}`;
  return (
    <div className="ps-cell-wrap">
      <button
        ref={button}
        type="button"
        className={`ps-cell${cell.kind === "own" ? " is-own" : ""}`}
        aria-expanded={open}
        aria-controls={open ? pickerId : undefined}
        aria-label={fill(t("fields.cell"), {
          role: roleName(role),
          type: row.type,
          value: `${cell.text} (${t(cell.kind === "own" ? "fields.cellOwn" : "fields.cellSuggested")})`,
        })}
        onClick={() => (open ? onClose() : onOpen())}
      >
        <span className={`ps-dot${cell.kind === "own" ? " is-own" : ""}`} aria-hidden="true" />
        <span className="ps-cell-text">{cell.text}</span>
      </button>
      {open && (
        <div
          className="ps-picker"
          id={pickerId}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onClose();
            }
          }}
        >
          <label>
            <span className="ps-label">{title}</span>
            <select ref={select} value={value} onChange={(e) => onPick((e.currentTarget as HTMLSelectElement).value)}>
              <option value={SUGGESTED}>{suggestedName ? fill(t("fields.suggestion"), { name: suggestedName }) : t("fields.noSuggestion")}</option>
              {c.candidates.map((x) => (
                <option key={x.ref} value={x.ref}>
                  {x.name}
                </option>
              ))}
              <option value={NONE}>{t("fields.noneOption")}</option>
            </select>
          </label>
          <button type="button" className="btn-link" onClick={onClose}>
            {t("fields.close")}
          </button>
        </div>
      )}
    </div>
  );
}
