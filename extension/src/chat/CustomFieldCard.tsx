import { useEffect, useState } from "preact/hooks";
import { useLocked } from "./card-frame";
import {
  checkCustomFieldProposal,
  checkCustomFieldValue,
  type CustomFieldProposal,
} from "@boardmate/shared/src/custom-fields";
import { fill, t } from "../i18n/en-custom";
import { AiLabel, FormattedValue, ProposalMessage, Rejected, useInvalid, ValueChoice, type ReadCurrent } from "./FieldProposalCard";
import { ChoiceButtons } from "./OptionPicker";

export interface CustomFieldCardProps {
  /** Unchecked from the stream: an invalid suggestion isn't shown. */
  proposal: unknown;
  /** Writes the approved (possibly edited) suggestion. */
  onApply: (p: CustomFieldProposal) => Promise<unknown>;
  /** The write succeeded (or may have gone through): the trace turn's text (ChatPanel adds it to the history). */
  onDone: (trace: string) => void;
  /** True while the write is in progress (ChatPanel then keeps the card on the next message). */
  onBusy?: (busy: boolean) => void;
  /** Usage: saved (approved), maybe saved (failed) or discarded. */
  onOutcome?: (outcome: "approved" | "rejected" | "failed") => void;
  /** The card rejected the suggestion and shows nothing (ChatPanel then doesn't wait for it). */
  onInvalid?: () => void;
  /** Reads the field's current value once, for "current → new" on short fields; without it, only the new value. */
  onReadCurrent?: ReadCurrent;
}

type Status = "idle" | "saving" | "saved" | "rejected" | "uncertain";

/** The trace turn (recognized by the engine's history-window.ts). Rich fields: without the value. */
function customTrace(p: CustomFieldProposal): string {
  if (p.kind === "html" || p.kind === "multiline") {
    return fill(t(p.mode === "append" ? "chat.traceAppended" : "chat.traceReplaced"), { field: p.fieldName, id: p.workItemId });
  }
  const shown = p.newValue.replace(/\s+/g, " ").slice(0, 400);
  return fill(t("custom.traceChanged"), { field: p.fieldName.replace(/\s+/g, " ").slice(0, 120), id: p.workItemId, value: shown });
}

/**
 * Approval card for a custom field (the field mapping). The field's display name
 * is shown, never the reference name. The value can be edited and is checked with
 * the same rules as the engine on every change. Nothing is written until Apply.
 */
export function CustomFieldCard({ proposal, onApply, onDone, onBusy, onOutcome, onInvalid, onReadCurrent }: CustomFieldCardProps) {
  // A revision is only ever the card's own read: one that came with the suggestion is dropped.
  const [checked] = useState(() => {
    const c = checkCustomFieldProposal(proposal);
    if (!c) return null;
    const { rev: _streamRev, ...rest } = c;
    return rest as CustomFieldProposal;
  });
  useInvalid(!checked, onInvalid);
  const [value, setValue] = useState(() => {
    if (!checked) return "";
    if (checked.kind !== "bool") return checked.newValue;
    const b = checkCustomFieldValue("bool", checked.newValue);
    return b.ok && b.value === true ? "yes" : "no";
  });
  const [status, setStatus] = useState<Status>("idle");
  const frozen = useLocked();
  const [error, setError] = useState<string | null>(null);
  // Short fields: current → new, like the field panel (one read, never a write). A failed read shows no row.
  const [current, setCurrent] = useState<string | null>(null);
  // The revision from that read: the write tests it, so a change since the user saw the value writes nothing.
  const [readRev, setReadRev] = useState<number | undefined>(undefined);
  const short = !!checked && checked.mode === "replace" && checked.kind !== "html" && checked.kind !== "multiline";
  useEffect(() => {
    if (!short || !onReadCurrent || !checked) return;
    let live = true;
    onReadCurrent(checked.workItemId, checked.field).then(
      (r) => {
        const v = typeof r === "string" ? r : r.value;
        const b = checked.kind === "bool" && v ? checkCustomFieldValue("bool", v) : null;
        if (!live) return;
        setCurrent(b?.ok ? (b.value === true ? t("custom.yes") : t("custom.no")) : v);
        if (typeof r !== "string" && r.rev !== undefined) setReadRev(r.rev);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);

  if (!checked) return null;
  if (status === "rejected") return <Rejected />;
  const p = checked;
  const valueCheck = checkCustomFieldValue(p.kind, value, p.allowed);
  const invalid = valueCheck.ok ? null : valueCheck.error;
  const edited: CustomFieldProposal = { ...p, newValue: value, ...(readRev !== undefined ? { rev: readRev } : {}) };

  if (status === "uncertain") {
    // May have been saved: locked (no new Apply), so an addition is never made twice.
    return (
      <ProposalMessage>
        <div className="proposal is-done">
          <p className="chat-error" role="alert">
            {error}
          </p>
        </div>
      </ProposalMessage>
    );
  }

  if (status === "saved") {
    return (
      <ProposalMessage>
        <div className="proposal is-done">
          <p className="proposal-done">
            <AiLabel /> <span>{t("custom.saved")}</span>
          </p>
        </div>
      </ProposalMessage>
    );
  }

  const approve = () => {
    if (invalid || status === "saving") return;
    setStatus("saving");
    setError(null);
    onBusy?.(true);
    onApply(edited).then(
      () => {
        onBusy?.(false);
        setStatus("saved");
        onOutcome?.("approved");
        onDone(customTrace(edited));
      },
      (e: unknown) => {
        onBusy?.(false);
        setError(e instanceof Error ? e.message : t("error.generic"));
        if ((e as { uncertain?: unknown } | null)?.uncertain === true) {
          setStatus("uncertain");
          onOutcome?.("failed");
          onDone(fill(t("chat.traceMaybeSaved"), { field: edited.fieldName.replace(/\s+/g, " ").slice(0, 120), id: edited.workItemId }));
          return;
        }
        setStatus("idle");
      },
    );
  };

  const label = t("custom.valueLabel");
  const input =
    p.kind === "pick" ? (
      // Only the allowed values: buttons for a few, otherwise a combobox without a free value.
      <ValueChoice label={label} value={value} allowed={p.allowed ?? []} onChange={setValue} />
    ) : p.kind === "bool" ? (
      <ChoiceButtons
        label={label}
        value={value}
        options={[
          { value: "yes", label: t("custom.yes") },
          { value: "no", label: t("custom.no") },
        ]}
        onChange={setValue}
      />
    ) : p.kind === "html" || p.kind === "multiline" ? (
      <>
        <textarea aria-label={label} rows={4} value={value} onInput={(e) => setValue(e.currentTarget.value)} />
        {/* HTML field: the markdown as written (formatted); custom fields get no images, so no badges. */}
        {p.kind === "html" && <FormattedValue text={value} count={0} />}
      </>
    ) : (
      <input
        aria-label={label}
        // A person can only be changed via find_person (the assistant); the card shows who.
        readOnly={p.kind === "person"}
        type={p.kind === "date" ? "date" : "text"}
        inputMode={p.kind === "number" || p.kind === "integer" ? "decimal" : undefined}
        value={value}
        onInput={(e) => setValue(e.currentTarget.value)}
      />
    );

  return (
    <ProposalMessage>
      <div className="proposal create-proposal" data-phase={status}>
        <h3 className="proposal-title">
          <AiLabel />{" "}
          {fill(t(p.mode === "append" ? "custom.appendTitle" : "custom.title"), { field: p.fieldName, id: p.workItemId })}
        </h3>
        {current !== null && (
          <p className="proposal-change">
            <del className="proposal-tone">{current || "—"}</del> <span aria-hidden="true">→</span> <strong className="proposal-new">{p.kind === "bool" ? t(value === "yes" ? "custom.yes" : "custom.no") : value}</strong>
          </p>
        )}
        {/* The pickers have their own names (radio group/combobox): a <label> around them would rename the first button. */}
        {p.kind === "pick" || p.kind === "bool" ? (
          <div className="create-field">{input}</div>
        ) : (
          <label className="create-field">{input}</label>
        )}
        {invalid || error ? (
          <p className="chat-error" role="alert">
            {invalid ?? error}
          </p>
        ) : null}
        {!frozen && <div className="btn-row">
          {status === "saving" ? (
            <span className="chat-status" role="status">
              <span className="dt-spinner" />
              {t("custom.saving")}
            </span>
          ) : null}
          <button type="button" className="btn-ghost" disabled={status === "saving"} onClick={() => {
              setStatus("rejected");
              onOutcome?.("rejected");
            }}>
            {t("custom.reject")}
          </button>
          <button type="button" className="btn-primary" disabled={invalid !== null || status === "saving"} onClick={approve}>
            {t("custom.approve")}
          </button>
        </div>}
      </div>
    </ProposalMessage>
  );
}

export default CustomFieldCard;
