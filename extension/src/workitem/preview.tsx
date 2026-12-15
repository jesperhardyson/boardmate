import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { KeyboardEvent, ReactNode } from "react";
import { placeImages, sanitizedTree, textToHtml, tokenizeImages, type SafeNode } from "@boardmate/shared";
import { fill, t } from "../i18n/en-panel-run";
import { FieldKindIcon, type FieldKind } from "../prompts/field-kind";
import { htmlToText } from "../ui/html-to-text";
import { withImageChips } from "../ui/image-chips";

export type RunStatus = "running" | "done" | "incomplete";

export interface PreviewProps {
  /** The template's title and the field it writes to (readable name and icon). */
  title: string;
  fieldName: string;
  kind: FieldKind;
  /** The model's response as it streams in. */
  text: string;
  /** The value written to the field if the user applies it; default is the text as HTML. */
  proposal?: string;
  /** The target field shows HTML (default). false = string field: suggestion and original show as plain text. */
  formatted?: boolean;
  /** The response is HTML (format formatted): show the stream without tags while it comes in. */
  stripTags?: boolean;
  status: RunStatus;
  /** The field's current value as it stands in the form: undefined = not read (yet), null = the read failed. */
  current?: string | null;
  /** Guidance instead of a suggestion (for example an empty field): shown as a notice, without Use. */
  notice?: string | null;
  /** Error to show (the engine's message or a refused write). */
  error?: string | null;
  onApprove: () => void;
  onCancel: () => void;
  onRerun: () => void;
  onStop: () => void;
  /** Replaces the suggestion view when the response is done (for example several fields). */
  content?: ReactNode;
  /** Label and lock for the main button when `content` is used. */
  approveLabel?: string;
  approveDisabled?: boolean;
  /** The template only shows text: no target field and no reminder to save. */
  textOnly?: boolean;
  /** Use in field went through: the reminder to save shows (only now), with Undo and Done instead of the actions. */
  applied?: boolean;
  /** Undo after Use in field (writes the field's old value back); without it only Done. */
  onUndo?: () => void;
  /** Done after Use in field: back to the templates. */
  onDone?: () => void;
  /** A write (Use in field or Undo) is in flight: Use, Undo and Run again are disabled until it's done. */
  busy?: boolean;
}

const imageLabel = (n: number): string => fill(t("run.image"), { n });

/** Elements from the allowlisted tree — never innerHTML. Image markers become chips (at most `count`). */
function safeNodes(nodes: SafeNode[], count: number, seen: Set<number>): ReactNode[] {
  return nodes.map((n, i) => {
    if ("text" in n) return withImageChips(n.text, imageLabel, count, seen);
    if (n.tag === "br") return <br key={i} />;
    const Tag = n.tag;
    return <Tag key={i}>{safeNodes(n.children, count, seen)}</Tag>;
  });
}

function hasText(nodes: SafeNode[]): boolean {
  return nodes.some((n) => ("text" in n ? n.text.trim() !== "" : hasText(n.children)));
}

/** A field value as it looks in the field: allowlisted HTML, or plain text for string fields. */
export function FieldValue({ value, formatted, count = Infinity }: { value: string; formatted: boolean; count?: number }): ReactNode {
  return formatted ? (
    <div className="run-html">{safeNodes(sanitizedTree(value), count, new Set())}</div>
  ) : (
    <pre className="run-text">{value}</pre>
  );
}

type Tab = "proposal" | "original";
const TABS: readonly Tab[] = ["proposal", "original"];
const TAB_LABEL = { proposal: "run.tabProposal", original: "run.tabOriginal" } as const;
let tabSeq = 0;

/** The suggestion and the field's current value in two tabs; without a current value only the suggestion.
 * HTML fields: images show as chips where they are and end up, and lost images are warned about. */
export function Body({ proposal, current, formatted }: { proposal: string; current?: string | null; formatted: boolean }): ReactNode {
  const [tab, setTab] = useState<Tab>("proposal");
  const [prefix] = useState(() => `run-tab-${++tabSeq}`);
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  // Original with markers, so the chips show where the field's images are.
  const original = useMemo(() => (current != null && formatted ? tokenizeImages(current) : current), [current, formatted]);
  const images = useMemo(
    () => (formatted && current != null ? placeImages(proposal, current) : undefined),
    [proposal, current, formatted],
  );
  const hasOriginal = useMemo(
    () => original != null && (formatted ? hasText(sanitizedTree(original)) : original.trim() !== ""),
    [original, formatted],
  );
  const lost = images?.lost ? (
    <p className="dt-note dt-warning" role="status">
      {images.lost === 1 ? t("run.imageLostOne") : fill(t("run.imageLostMany"), { n: images.lost })}
    </p>
  ) : null;
  const proposed = <FieldValue value={proposal} formatted={formatted} count={images?.count} />;
  if (!hasOriginal) return (
    <>
      {lost}
      {proposed}
    </>
  );

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>): void {
    const i = TABS.indexOf(tab);
    const next =
      e.key === "ArrowRight" ? TABS[(i + 1) % TABS.length]
      : e.key === "ArrowLeft" ? TABS[(i - 1 + TABS.length) % TABS.length]
      : e.key === "Home" ? TABS[0]
      : e.key === "End" ? TABS[TABS.length - 1]
      : undefined;
    if (!next) return;
    e.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <>
      {lost}
      <div className="tabs run-tabs" role="tablist" aria-label={t("run.tabs")}>
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`${prefix}-${id}`}
            ref={(el) => {
              tabRefs.current[id] = el;
            }}
            className={`tab${id === tab ? " is-active" : ""}`}
            aria-selected={id === tab ? "true" : "false"}
            aria-controls={`${prefix}-panel`}
            tabIndex={id === tab ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={onKeyDown}
          >
            {t(TAB_LABEL[id])}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${prefix}-panel`} aria-labelledby={`${prefix}-${tab}`} tabIndex={0}>
        {tab === "proposal" ? proposed : <FieldValue value={original!} formatted={formatted} />}
      </div>
    </>
  );
}

/**
 * The focus view when a template runs: takes over the panel. Waiting (skeleton, then the
 * streaming text), done (the Suggestion/Original tabs), incomplete response and, after Use in field, the reminder to
 * save. The AI disclaimer is always shown — once (P3: one AI notice per view, no separate AI badge).
 */
export function Preview({
  title,
  fieldName,
  kind,
  text,
  proposal = textToHtml(text),
  formatted = true,
  stripTags = false,
  status,
  current,
  notice,
  error,
  onApprove,
  onCancel,
  onRerun,
  onStop,
  content,
  approveLabel,
  approveDisabled: approveBlocked,
  textOnly = false,
  applied = false,
  onUndo,
  onDone,
  busy = false,
}: PreviewProps) {
  const backRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  // Focus on "← All templates" when the view opens (logical focus order).
  useEffect(() => backRef.current?.focus(), []);
  // Nothing to use until there's text — otherwise an empty string is written over the field.
  // The suggestion can also be empty after sanitizing (for example only an image).
  const approveDisabled = approveBlocked ?? (text.trim() === "" || proposal.trim() === "");
  // If the buttons change (Stop ↔ Use/Run again) while focus was on one of them,
  // focus falls to body: move it to the new primary control. Otherwise focus is left.
  useEffect(() => {
    const el = document.activeElement;
    if (el && el !== document.body) return;
    const first = actionsRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    first?.focus();
  }, [status, applied]);

  return (
    <section className="run-view" aria-labelledby="run-name">
      <div className="run-head">
        <button type="button" className="btn-link run-back" ref={backRef} onClick={onCancel}>
          <span aria-hidden="true">← </span>
          {t("run.back")}
        </button>
      </div>
      <div className="run-title">
        <FieldKindIcon kind={kind} />
        <div>
          <h2 className="run-name" id="run-name">
            {title}
          </h2>
          <p className="run-target">{textOnly ? t("run.textOnlyTarget") : fill(t("run.target"), { field: fieldName })}</p>
        </div>
      </div>

      {status === "running" ? (
        <>
          <p className="chat-status run-status" role="status">
            <span className="dt-spinner" />
            {t("run.working")}
          </p>
          {text === "" ? (
            <div className="run-skeleton" data-testid="preview-loading" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
          ) : (
            // Always as text children: tags are removed, but nothing is parsed as HTML.
            <pre className="run-text run-stream">{stripTags ? htmlToText(text) : text}</pre>
          )}
          <div className="btn-row run-actions" ref={actionsRef}>
            <button type="button" className="btn-ghost" onClick={onStop}>
              <span aria-hidden="true">■ </span>
              {t("run.stop")}
            </button>
          </div>
        </>
      ) : (
        <>
          {notice ? (
            <p className="dt-note run-notice" role="status">
              {notice}
            </p>
          ) : (
            // Body unmounts during the run, so a new run always starts on Suggestion.
            (content ?? <Body proposal={proposal} current={current} formatted={formatted} />)
          )}
          {status === "incomplete" && (
            <p className="chat-error" data-testid="incomplete">
              {t("preview.incomplete")}
            </p>
          )}
          {applied ? (
            // After Use in field: the reminder to save (only now, P2), Undo when the old value can be written back, Done.
            <>
              <p className="run-applied" role="status">
                <span aria-hidden="true">✓ </span>
                {fill(t("run.saveHint"), { field: fieldName })}
              </p>
              <div className="btn-row run-actions" ref={actionsRef}>
                <button type="button" className="btn-primary" onClick={onDone ?? onCancel}>
                  {t("run.done")}
                </button>
                {onUndo && (
                  <button type="button" className="btn-ghost" onClick={onUndo} disabled={busy}>
                    {t("run.undo")}
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="btn-row run-actions" ref={actionsRef}>
              {notice ? null : (
                <button type="button" className="btn-primary" onClick={onApprove} disabled={approveDisabled || busy}>
                  {approveLabel ?? t("run.apply")}
                </button>
              )}
              <button type="button" className="btn-ghost" onClick={onRerun} disabled={busy}>
                <span aria-hidden="true">↻ </span>
                {t("run.again")}
              </button>
              <button type="button" className="btn-link" onClick={onCancel}>
                {t("preview.cancel")}
              </button>
            </div>
          )}
          {/* After the buttons: an extra row before them moves the button row in the diffing and focus can get stuck. */}
          {error && (
            <p className="chat-error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
      <p className="dt-hint run-disclaimer" data-testid="ai-disclaimer">
        {t("ai.disclaimer")}
      </p>
    </section>
  );
}
