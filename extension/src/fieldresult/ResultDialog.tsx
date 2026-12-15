import "./result.css";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { placeImages, sanitizedTree, tokenizeImages, type SafeNode } from "@boardmate/shared";
import { FieldValue } from "../workitem/preview";
import { fill, t } from "../i18n/en-panel-run";
import { BoardmateMark } from "../ui/BoardmateMark";
import type { ResultDialogClose, ResultDialogData } from "../workitem/result-dialog-config";

export interface ResultDialogProps extends ResultDialogData {
  workItemId?: number;
  workItemTitle?: string;
  close: (result: ResultDialogClose) => void;
}

function hasText(nodes: SafeNode[]): boolean {
  return nodes.some((n) => ("text" in n ? n.text.trim() !== "" : hasText(n.children)));
}

/**
 * The focus view for a long field suggestion (P2): Current | Suggested side by side in a wide host dialog. Use in
 * field writes in the panel's iframe (via `use`); only then the reminder to save shows, with Undo and Done.
 * One AI notice (P3), in the footer. Escape cancels, like the host's close button.
 */
export function ResultDialog({ title, fieldName, current, proposal, formatted, use, undo, close, workItemId, workItemTitle }: ResultDialogProps) {
  const [applied, setApplied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const primary = useRef<HTMLButtonElement>(null);

  // The field's images as chips where they are and where they end up; lost images are warned about.
  const original = useMemo(() => (current != null && formatted ? tokenizeImages(current) : current), [current, formatted]);
  const images = useMemo(() => (formatted && current != null ? placeImages(proposal, current) : undefined), [proposal, current, formatted]);
  const empty = current != null && (formatted ? !hasText(sanitizedTree(original ?? "")) : current.trim() === "");

  // Focus on the primary button: Use in field, then Done after the write.
  useEffect(() => primary.current?.focus(), [applied]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close("cancel");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  /** Calls the panel (use or undo); a broken connection gives the generic error instead of a hanging dialog. */
  async function call(fn: () => Promise<string | null>, next: boolean): Promise<void> {
    setBusy(true);
    setError(null);
    let failure: string | null;
    try {
      failure = await fn();
    } catch {
      failure = t("error.generic");
    }
    setBusy(false);
    if (failure) setError(failure);
    else setApplied(next);
  }

  const subtitle = [
    workItemId !== undefined ? fill(t("result.subtitle"), { id: workItemId, title: workItemTitle ?? "" }).trim() : "",
    fill(t("run.target"), { field: fieldName }),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section className="rd" aria-label={title}>
      <div className="rd-head">
        <BoardmateMark />
        <p className="rd-sub">{subtitle}</p>
      </div>
      <div className="rd-cols">
        <section className="rd-col" aria-labelledby="rd-current">
          <h2 className="rd-label" id="rd-current">
            {t("result.current")}
          </h2>
          {current === null ? (
            <p className="rd-empty">{t("result.unread")}</p>
          ) : empty ? (
            <p className="rd-empty">{t("result.empty")}</p>
          ) : (
            <FieldValue value={original ?? ""} formatted={formatted} />
          )}
        </section>
        <section className="rd-col rd-suggested" aria-labelledby="rd-suggested">
          <h2 className="rd-label" id="rd-suggested">
            {t("result.suggested")}
          </h2>
          {images?.lost ? (
            <p className="dt-note dt-warning" role="status">
              {images.lost === 1 ? t("run.imageLostOne") : fill(t("run.imageLostMany"), { n: images.lost })}
            </p>
          ) : null}
          <FieldValue value={proposal} formatted={formatted} count={images?.count} />
        </section>
      </div>
      {error && (
        <p className="chat-error rd-error" role="alert">
          {error}
        </p>
      )}
      <div className="rd-foot">
        {applied ? (
          <>
            <p className="rd-applied" role="status">
              <span aria-hidden="true">✓ </span>
              {fill(t("run.saveHint"), { field: fieldName })}
            </p>
            <div className="btn-row">
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => void call(undo, false)}>
                {t("run.undo")}
              </button>
              <button type="button" className="btn-primary" ref={primary} onClick={() => close("done")}>
                {t("run.done")}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="dt-hint rd-disclaimer" data-testid="ai-disclaimer">
              {t("ai.disclaimer")}
            </p>
            <div className="btn-row">
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => close("rerun")}>
                <span aria-hidden="true">↻ </span>
                {t("run.again")}
              </button>
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => close("cancel")}>
                {t("preview.cancel")}
              </button>
              <button type="button" className="btn-primary" ref={primary} disabled={busy || !proposal.trim()} onClick={() => void call(use, true)}>
                {t("run.apply")}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
