import { useState } from "preact/hooks";
import type { ReactNode } from "react";
import { fill, t } from "../i18n/en-cards";
import "./change-table.css";

// K6: field changes on many work items as a table (the move card, a plan of only
// bulk steps, and a plan step's details). Presentation only: the caller owns the
// selection and the outcomes. Titles and values are shown as text, never HTML.

export interface ChangeRow {
  /** The selection key (the plan's row key, or the work item's id). */
  key: string;
  /** "#id title": a link or a chip. */
  item: ReactNode;
  /** The checkbox's label: "#51 Schedule a pickup time". */
  label: string;
  /** The field's display name (the filter pills count per field). */
  field: string;
  /** The value before; empty = not known, then only "→ new" is shown (no extra reads per row). */
  old?: string;
  new: string;
  /** Indented under its parent in the same list (the backlog's children). */
  child?: boolean;
  on?: boolean;
  /** Can't be ticked: running, done earlier, or the step it belongs to is blocked. */
  locked?: boolean;
  /** The outcome: "✓", "Skipped" …; or `bad`, the reason it failed (shown as "Failed · reason" in the error colour). */
  res?: string;
  bad?: string;
}

/** A path as the table shows it: the root iteration is "No sprint", otherwise the last segment. */
export function pathText(field: string, path: string): string {
  if (!path.includes("\\")) return field === "System.IterationPath" ? t("chat.noSprint") : path;
  return path.slice(path.lastIndexOf("\\") + 1);
}

/** "5 done · 1 failed — #53: locked": the footer's sum over the rows that ran (the first reason only). */
export function changeSummary(rows: readonly ChangeRow[]): string {
  const bad = rows.filter((r) => r.bad);
  const sum = fill(t("chat.changeSum"), { done: rows.filter((r) => r.res === "✓").length, failed: bad.length });
  return bad.length ? `${sum} — ${bad[0].label}: ${bad[0].bad}` : sum;
}

/**
 * The table: checkbox | Work item | Field | Change (old struck through → new) | Result.
 * With `pick` the rows (and the header's select-all) have checkboxes; with `fields`
 * the Field column shows, plus filter pills when the rows touch more than one field.
 */
export function ChangeTable({ rows, pick, fields }: { rows: ChangeRow[]; pick?: (keys: string[], on: boolean) => void; fields?: boolean }) {
  const [filter, setFilter] = useState("");
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.field, (counts.get(r.field) ?? 0) + 1);
  const shown = filter ? rows.filter((r) => r.field === filter) : rows;
  const free = shown.filter((r) => !r.locked);
  return (
    <>
      {fields && counts.size > 1 ? (
        <div className="change-pills" role="group" aria-label={t("chat.changeShow")}>
          {[["", t("chat.changeAll"), rows.length] as const, ...[...counts].map(([f, n]) => [f, f, n] as const)].map(([f, label, n]) => (
            <button key={f} type="button" className="change-pill" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {label} {n}
            </button>
          ))}
        </div>
      ) : null}
      <div className="change-scroll">
        <table className="change-table">
          <thead>
            <tr>
              {pick ? (
                <th>
                  <input
                    type="checkbox"
                    aria-label={t("chat.changeSelectAll")}
                    checked={free.length > 0 && free.every((r) => r.on)}
                    disabled={free.length === 0}
                    onChange={(e) => pick(free.map((r) => r.key), e.currentTarget.checked)}
                  />
                </th>
              ) : null}
              <th>{t("chat.changeItem")}</th>
              {fields ? <th>{t("chat.changeField")}</th> : null}
              <th>{t("chat.changeChange")}</th>
              <th>{t("chat.changeResult")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key} className={pick && !r.on ? "is-off" : undefined}>
                {pick ? (
                  <td>
                    <input
                      type="checkbox"
                      aria-label={fill(t("chat.changeInclude"), { item: r.label, field: r.field })}
                      checked={r.on}
                      disabled={r.locked}
                      onChange={(e) => pick([r.key], e.currentTarget.checked)}
                    />
                  </td>
                ) : null}
                <td className={r.child ? "is-child" : undefined}>{r.item}</td>
                {fields ? <td>{r.field}</td> : null}
                <td>
                  {r.old ? <del>{r.old}</del> : null} → <span className="proposal-new">{r.new}</span>
                </td>
                <td className={r.bad ? "is-bad" : r.res === "✓" ? "is-ok" : undefined}>{r.bad ? fill(t("chat.changeFailed"), { error: r.bad }) : r.res}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
