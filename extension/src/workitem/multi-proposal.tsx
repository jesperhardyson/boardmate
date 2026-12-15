import { useRef, useState } from "preact/hooks";
import type { KeyboardEvent } from "react";
import { fill, t } from "../i18n/en-panel-run";
import { Body } from "./preview";

/** A field in a multi-field suggestion: the value that would be written, or null (no section). */
export interface MultiField {
  refName: string;
  label: string;
  proposal: string | null;
  current?: string | null;
  formatted: boolean;
}

export interface MultiProposalProps {
  fields: MultiField[];
  written: ReadonlySet<string>;
  onApproveField: (refName: string) => void;
}

let seq = 0;

/**
 * The suggestion for a multi-field template: one tab per field, each
 * with Suggestion/Original. A field without a section in the response shows as "No
 * suggestion" and can never be written. Each field can be applied on its own.
 */
export function MultiProposal({ fields, written, onApproveField }: MultiProposalProps) {
  const [active, setActive] = useState(0);
  const [prefix] = useState(() => `multi-${++seq}`);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const field = fields[active];

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>): void {
    const n = fields.length;
    const next =
      e.key === "ArrowRight" ? (active + 1) % n
      : e.key === "ArrowLeft" ? (active - 1 + n) % n
      : e.key === "Home" ? 0
      : e.key === "End" ? n - 1
      : undefined;
    if (next === undefined) return;
    e.preventDefault();
    setActive(next);
    refs.current[next]?.focus();
  }

  return (
    <>
      <div className="tabs run-tabs" role="tablist" aria-label={t("multi.tabs")}>
        {fields.map((f, i) => (
          <button
            key={f.refName}
            type="button"
            role="tab"
            id={`${prefix}-${i}`}
            ref={(el) => {
              refs.current[i] = el;
            }}
            className={`tab${i === active ? " is-active" : ""}`}
            aria-selected={i === active ? "true" : "false"}
            aria-controls={`${prefix}-panel`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={onKeyDown}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${prefix}-panel`} aria-labelledby={`${prefix}-${active}`} tabIndex={0}>
        {field.proposal === null ? (
          <p className="dt-note">{fill(t("multi.none"), { field: field.label })}</p>
        ) : (
          // key: each field starts on Suggestion.
          <Body key={field.refName} proposal={field.proposal} current={field.current} formatted={field.formatted} />
        )}
        {written.has(field.refName) ? (
          <p className="dt-hint" role="status">
            {fill(t("multi.written"), { field: field.label })}
          </p>
        ) : (
          <div className="btn-row">
            <button
              type="button"
              className="btn-ghost"
              disabled={field.proposal === null || field.proposal.trim() === ""}
              onClick={() => onApproveField(field.refName)}
            >
              {fill(t("multi.apply"), { field: field.label })}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
