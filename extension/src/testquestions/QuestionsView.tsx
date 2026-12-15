import { useState } from "preact/hooks";
import { MAX_QUESTION_CHARS, type SavedQuestion } from "../chat/test-questions";
import { fill, t } from "../i18n/en-questions";
import { anonymizeAll, buildExport, exportFileName, isFollowUp, type ExportRow } from "./export";
import "./questions.css";

export interface QuestionsViewProps {
  questions: SavedQuestion[];
  /** The chat's tools (CHAT_TOOL_NAMES) to choose the expected tool from. */
  toolNames: readonly string[];
  /** Saves the list after a change or removal. False = storage couldn't be written. */
  onChange: (questions: SavedQuestion[]) => boolean;
  /** Clears the list (only after confirmation). False = storage couldn't be written. */
  onClear: () => boolean;
  onDownload: (json: string, fileName: string) => void;
  onClose: () => void;
  now: number;
}

/** What's saved for a row: the question and the tool as they stand (edited or undone). */
// The replacement is never saved over the original (then it couldn't be undone next time); a rewritten question is saved.
const toSaved = (r: ExportRow): SavedQuestion => ({
  ...r.original,
  question: r.edited ? r.question : r.original.question,
  expectTool: r.expectTool,
});

/** The export view: review, edit and download the saved test questions. */
export function QuestionsView(p: QuestionsViewProps) {
  const [rows, setRows] = useState<ExportRow[]>(() => anonymizeAll(p.questions));
  const [confirmClear, setConfirmClear] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  function update(next: ExportRow[], persist: boolean): void {
    setRows(next);
    if (persist) setSaveFailed(!p.onChange(next.map(toSaved)));
  }
  const patch = (i: number, change: Partial<ExportRow>, persist = true) =>
    update(
      rows.map((r, j) => (j === i ? { ...r, ...change } : r)),
      persist,
    );

  function download(): void {
    p.onDownload(`${JSON.stringify(buildExport(rows), null, 2)}\n`, exportFileName(p.now));
  }

  return (
    <div className="tq">
      <h2 className="tq-title">{fill(t("questions.title"), { n: rows.length })}</h2>
      <p className="tq-muted">{t("questions.intro")}</p>
      {rows.length > 0 && <p className="tq-note">{t("questions.notGuarantee")}</p>}
      {saveFailed && (
        <p className="tq-error" role="alert">
          {t("questions.saveFailed")}
        </p>
      )}
      {rows.length === 0 && <p className="tq-muted">{t("questions.empty")}</p>}

      <ol className="tq-list">
        {rows.map((r, i) => {
          const label = fill(t("questions.question"), { n: i + 1 });
          const known = r.expectTool === null || p.toolNames.includes(r.expectTool);
          const followUp = !r.includeHistory && isFollowUp(r.question);
          return (
            <li key={r.id} className="tq-item">
              <textarea
                className="tq-text"
                aria-label={label}
                rows={2}
                maxLength={MAX_QUESTION_CHARS}
                value={r.question}
                onInput={(e) => patch(i, { question: (e.currentTarget as HTMLTextAreaElement).value, edited: true })}
              />
              <label className="tq-field">
                <span>{t("questions.expectTool")}</span>
                <select
                  value={r.expectTool ?? ""}
                  onChange={(e) => patch(i, { expectTool: (e.currentTarget as HTMLSelectElement).value || null })}
                >
                  <option value="">{t("questions.noTool")}</option>
                  {p.toolNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                  {!known && <option value={r.expectTool!}>{fill(t("questions.unknownTool"), { name: r.expectTool! })}</option>}
                </select>
              </label>
              {r.history && (
                <label className="tq-check">
                  <input
                    type="checkbox"
                    checked={r.includeHistory}
                    onChange={(e) => patch(i, { includeHistory: (e.currentTarget as HTMLInputElement).checked }, false)}
                  />
                  {t("questions.includeHistory")}
                </label>
              )}
              {r.history && r.includeHistory && (
                <dl className="tq-history">
                  <dt>{t("questions.historyUser")}</dt>
                  <dd>{r.history[0].content}</dd>
                  <dt>{t("questions.historyAssistant")}</dt>
                  <dd>{r.history[1].content}</dd>
                </dl>
              )}
              {followUp && (
                <p className="tq-warn">{r.history ? t("questions.followUp") : t("questions.followUpNoHistory")}</p>
              )}
              <div className="tq-actions">
                {r.anonymized && (
                  <>
                    <span className="tq-muted">{t("questions.replaced")}</span>
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() =>
                        patch(i, {
                          question: r.original.question,
                          ...(r.original.history ? { history: r.original.history } : {}),
                          anonymized: false,
                          edited: false,
                        })
                      }
                    >
                      {t("questions.undo")}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="btn-ghost"
                  aria-label={fill(t("questions.removeLabel"), { n: i + 1 })}
                  onClick={() => update(
                    rows.filter((_, j) => j !== i),
                    true,
                  )}
                >
                  {t("questions.remove")}
                </button>
              </div>
            </li>
          );
        })}
      </ol>

      {confirmClear ? (
        <div className="tq-foot" role="group" aria-label={t("questions.clear")}>
          <span>{t("questions.clearConfirm")}</span>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              const cleared = p.onClear();
              setSaveFailed(!cleared);
              if (cleared) setRows([]);
              setConfirmClear(false);
            }}
          >
            {t("questions.clearYes")}
          </button>
          <button type="button" className="btn-ghost" onClick={() => setConfirmClear(false)}>
            {t("questions.cancel")}
          </button>
        </div>
      ) : (
        <div className="tq-foot">
          {rows.length > 0 && (
            <>
              <button type="button" className="btn-primary" onClick={download}>
                {t("questions.download")}
              </button>
              <button type="button" className="btn-ghost" onClick={() => setConfirmClear(true)}>
                {t("questions.clear")}
              </button>
            </>
          )}
          <button type="button" className="btn-ghost" onClick={p.onClose}>
            {t("questions.close")}
          </button>
        </div>
      )}
    </div>
  );
}
