import { CONNECTION } from "../i18n/en-connection";
import type { ChangedField, ConnectionView } from "./connection";
import "./connection.css";

// Rule 3: a shared setting anyone can write. Nothing goes to the AI service until this user has accepted it.

export interface ConfirmCardProps {
  connection: ConnectionView;
  changed: ChangedField[];
  /** This user has never confirmed a shared setting, so nothing "changed". */
  firstTime?: boolean;
  /** Confirming: the accept button is off, so it can't be sent twice. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmCard({ connection, changed, firstTime = false, busy = false, onConfirm, onCancel }: ConfirmCardProps) {
  const c = CONNECTION.confirm;
  const keyText = !connection.hasKey ? c.keyNone : firstTime ? c.keyNew : changed.includes("key") ? c.keyValue : "";
  const rows: { label: string; value: string; field: ChangedField }[] = [
    { label: c.provider, value: CONNECTION.providers[connection.provider], field: "provider" },
    { label: c.model, value: connection.model, field: "model" },
    { label: c.key, value: keyText, field: "key" },
  ];
  // The organization's own server: anyone can change its address, so it is shown in full. A fixed provider's address
  // is in the source and never changes, so it has no row (a move away from the own server shows as a provider change).
  if (connection.provider === "openai-compatible") rows.push({ label: c.address, value: connection.baseUrl, field: "address" });
  // A fixed provider's address can only change with a release; show that on the provider row, which stands for it.
  const isChanged = (field: ChangedField) =>
    changed.includes(field) || (field === "provider" && changed.includes("address") && !rows.some((r) => r.field === "address"));
  return (
    <section className="aic-card">
      <h3>{firstTime ? c.firstTitle : c.changedTitle}</h3>
      <p>{firstTime ? c.firstBody : c.changedBody}</p>
      <table>
        <tbody>
          {rows.map((r) => (
            <tr key={r.field}>
              <th scope="row">{r.label}</th>
              <td>{r.value}</td>
              {!firstTime && <td className={isChanged(r.field) ? "is-changed" : undefined}>{isChanged(r.field) ? c.changed : c.unchanged}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ps-muted">{firstTime ? c.firstAdvice : c.advice}</p>
      <div className="aic-actions">
        <button type="button" className="btn-primary" disabled={busy} onClick={onConfirm}>{c.accept}</button>
        <button type="button" className="btn-ghost" onClick={onCancel}>{c.reject}</button>
      </div>
    </section>
  );
}
