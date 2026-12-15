import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { CardFrameCtx, isDim, StatusLine } from "./card-frame";
import type { ReactNode } from "react";
import {
  fieldProposalValue,
  MAX_ALLOWED_STATES,
  placeImages,
  proposalFieldKind,
  tokenizeImages,
  type FieldProposalMode,
} from "@boardmate/shared";
import { markdownToHtml } from "@boardmate/shared/src/markdown-html";
import { MarkdownPreview } from "../ui/markdown-preview";
import { fieldLabel, fieldTitle, fill, t, type ChatStringKey } from "../i18n/en-chat-lazy";
import { htmlToText } from "../ui/html-to-text";
import { withImageChips } from "../ui/image-chips";

export interface ChatProposal {
  workItemId: number;
  field: string;
  /** replace: the field's whole new value. append: ONLY the addition, as plain text
   * (the hub reads the live value on approval). add/remove: the tag. */
  newValue: string;
  /** Missing = replace (the proposal chunk); "append" comes from the field-append chunk,
   * "add"/"remove" from the field-tags chunk. */
  mode?: FieldProposalMode;
  /** Only State: the type's valid states, if known (shown as text). */
  allowed?: string[];
  /** Only Assigned to: the person's name (newValue is the uniqueName, "" = none). */
  displayName?: string;
  /** The work item's revision from the card's read — the write tests /rev against it (K3). */
  rev?: number;
}

/** Reads a field's current value: text, or text and the work item's revision. */
export type ReadCurrent = (workItemId: number, field: string) => Promise<string | { value: string; rev?: number }>;

/** Rich content that's lost when a rich field is replaced with plain text (K2). Images (`<img`) are counted
 * separately: they come along as markers, otherwise the card warns with a count. */
const RICH = /<(?:table|a\s|ul|ol|li|strong|b[\s>]|em|i[\s>]|h[1-6]|pre|code)/i;
const imageLabel = (n: number): string => fill(t("chat.image"), { n });

/** The HTML field's suggestion as it's written (MarkdownPreview). Image markers become badges (at most `count`). */
export function FormattedValue({ text, count }: { text: string; count?: number }) {
  const seen = new Set<number>();
  return <MarkdownPreview text={text} className="proposal-rich" renderText={(s) => withImageChips(s, imageLabel, count, seen)} />;
}

/** idle → applying → applied; idle → rejected. An error in the write → back to idle;
 * an addition that may have been saved (network error) → uncertain, without buttons. */
export type FieldProposalStatus = "idle" | "applying" | "applied" | "rejected" | "uncertain";

import { CHOICE_BUTTONS_MAX, ChoiceButtons, OptionPicker } from "./OptionPicker";

/** How much of the field's current content is shown before "Show more". */
const CURRENT_PREVIEW_CHARS = 600;

export { fieldLabel, fieldTitle, fill, htmlToText };

/** Badge and collapsed row per mode (tags have add/remove, the others replace/append). */
const BADGES: Record<FieldProposalMode, ChatStringKey> = {
  replace: "chat.modeReplace",
  append: "chat.modeAppend",
  add: "chat.modeTagAdd",
  remove: "chat.modeTagRemove",
};
const APPLIED: Record<FieldProposalMode | "assign" | "unassign", ChatStringKey> = {
  replace: "chat.proposalAppliedReplace",
  append: "chat.proposalAppliedAppend",
  add: "chat.proposalAppliedTagAdd",
  remove: "chat.proposalAppliedTagRemove",
  assign: "chat.proposalAppliedAssign",
  unassign: "chat.proposalAppliedUnassign",
};

/** The proposal cards' frame: part of the assistant's turn (in its column, without an avatar of its own). */
export function ProposalMessage({ children }: { children: ReactNode }) {
  // Phase D: a decided card keeps its look; the frame locks it and shows the status line (card-frame.tsx).
  const f = useContext(CardFrameCtx);
  return (
    <div className={f ? `msg proposal-msg is-settled${isDim(f.status) ? " is-dim" : ""}` : "msg proposal-msg"} data-role="assistant">
      {f ? (
        <div className="card-col">
          {f.lock ? (
            <fieldset disabled className="card-lock">
              {children}
            </fieldset>
          ) : (
            children
          )}
          <StatusLine f={f} />
        </div>
      ) : (
        children
      )}
    </div>
  );
}

/** The cards' header label (AI transparency): "AI suggestion ·" before the card's title. */
export function AiLabel() {
  return (
    <>
      <span className="proposal-ai-label">{t("chat.aiSuggestion")}</span>{" "}
      <span className="proposal-dot" aria-hidden="true">
        ·
      </span>
    </>
  );
}

/** A discarded proposal card: collapsed to a greyed "AI suggestion · Discarded". */
export function Rejected() {
  return (
    <ProposalMessage>
      <div className="proposal is-done is-rejected">
        <p className="proposal-done proposal-tone">
          <AiLabel /> <span>{t("chat.proposalRejected")}</span>
        </p>
      </div>
    </ProposalMessage>
  );
}

/** The cards' Apply/Discard with "Saving…" while the write is in progress (then both are disabled). */
export function Actions({
  busy,
  blocked,
  approveLabel,
  onApprove,
  onReject,
}: {
  busy: boolean;
  /** Apply disabled even when nothing is in progress (e.g. nothing checked). */
  blocked?: boolean;
  approveLabel?: string;
  onApprove: () => void;
  onReject: () => void;
}) {
  // A decided card: the status line takes the buttons' place.
  if (useContext(CardFrameCtx)) return null;
  return (
    <div className="btn-row">
      {busy && (
        <span className="chat-status" role="status">
          <span className="dt-spinner" />
          {t("chat.applying")}
        </span>
      )}
      <button type="button" className="btn-ghost" disabled={busy} onClick={onReject}>
        {t("chat.reject")}
      </button>
      <button type="button" className="btn-primary" disabled={busy || blocked} onClick={() => onApprove()}>
        {approveLabel ?? t("preview.approve")}
      </button>
    </div>
  );
}

/** Renders a path (iteration/area) as a link if it's known, otherwise as text. */
export type RenderPath = (kind: "iteration" | "area", path: string) => ReactNode;

type Current =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "error"; noUrl: boolean }
  | { state: "loaded"; text: string };

/** A rejected suggestion (no card shown) is reported to the chat once, so the reply suggestions don't wait for it. */
export function useInvalid(invalid: boolean, onInvalid?: () => void): void {
  useEffect(() => {
    if (invalid) onInvalid?.();
  }, [invalid]);
}

export interface FieldProposalCardProps {
  /** The mode (Replace/Append/Add tag/Remove tag) follows `proposal.mode`. */
  proposal: ChatProposal;
  /** Renders the work item's #id (chip/link) as in the chat. */
  renderRef: (id: number, key: string) => ReactNode;
  status: FieldProposalStatus;
  /** Error from the latest write attempt (Apply can be retried). */
  error?: string | null;
  /** Apply, with the revision from the card's read if known and the value that's
   * written (for State one of the allowed values, otherwise the suggestion's). */
  onApprove: (rev: number | undefined, value: string) => void;
  onReject: () => void;
  /** Reads the field's live value (HTML for rich text fields, otherwise plain text):
   * on a click on "Show current", and for State/Priority once when the card
   * is shown (current → new), and for Replace in rich fields on approval.
   * Without it neither the button nor the current value is shown. */
  onReadCurrent?: ReadCurrent;
  /** Iteration/Area: the paths as links where they're known. Without it: text. */
  renderPath?: RenderPath;
}

/**
 * Approval card for a field suggestion from the assistant. The write itself, the lock against
 * double clicks and the trace turn are in ChatPanel; the card shows the effect and
 * reports clicks. The model's and the field's text are only shown as text.
 */
export function FieldProposalCard({
  proposal,
  renderRef,
  status,
  error,
  onApprove,
  onReject,
  onReadCurrent,
  renderPath,
}: FieldProposalCardProps) {
  const [current, setCurrent] = useState<Current>({ state: "idle" });
  // State: the user can choose another of the allowed values before approving.
  const [chosen, setChosen] = useState(proposal.newValue);
  const [showCurrent, setShowCurrent] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Replace in rich fields (K2): the warning shows (rich content was read), a second click
  // is required (the warning came only on approval) and the read on approval is in progress.
  const [rich, setRich] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [checking, setChecking] = useState<boolean | "failed">(false);
  // Images (Replace in rich fields): the number in the field and how many the suggestion drops, from the latest read.
  const [images, setImages] = useState<{ count: number; lost: number } | undefined>(undefined);
  // The revision from the latest successful read (K3).
  const revRef = useRef<number | undefined>(undefined);
  // The read is started once (two quick clicks don't get to see new state).
  const readingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const kind = proposalFieldKind(proposal.field) ?? "html";
  const { mode, newValue } = proposal;
  const append = mode === "append";
  // State/Priority: current → new is the card's core, so the short value
  // is read once when the card is shown (one read, never a write).
  // Assigned to: newValue is the uniqueName ("" = none), the name is shown.
  const person = kind === "person";
  const path = kind === "path";
  // A title being replaced: Now → New like State, and can be edited before approving.
  const editable = kind === "text" && !append;
  const change = kind === "state" || kind === "priority" || person || path || editable;
  const editedValue = editable ? fieldProposalValue(proposal.field, "replace", chosen) : chosen;
  const invalidEdit = editable && editedValue === null;
  // Iteration/Area: the path as a link where it's known.
  const shown = (v: string): ReactNode =>
    path && renderPath && v ? renderPath(proposal.field === "System.IterationPath" ? "iteration" : "area", v) : v;
  const chip = renderRef(proposal.workItemId, "ref");
  // "Description on #7"; a field name ending in "to" reads on its own ("Assigned to #7").
  const title = fieldTitle(proposal.field);
  const heading = title.endsWith(" to") ? title : fill(t("chat.proposalFieldOn"), { field: title });
  const none = t("chat.assignNone");
  const name = proposal.displayName || newValue;

  // A rich text field being replaced: read on approval and warns about formatting.
  const richReplace = kind === "html" && !append && !!onReadCurrent;

  useEffect(() => {
    if (change && onReadCurrent) loadCurrent();
    // Once per card (the suggestion never changes during the card's lifetime).
  }, []);
  // A write error (e.g. "The work item changed"): read again, so that current and
  // the revision apply to the work item as it is now.
  useEffect(() => {
    if (error && change && onReadCurrent) loadCurrent();
  }, [error]);

  // Applied or discarded: the card stays in place with its content and the outcome in the header, without buttons.
  const done = status === "applied" || status === "rejected";
  let outcome: ReactNode = null;
  if (status === "applied") {
    // Title append reads like a replace ("✓ Title updated on").
    const key = person ? (newValue ? "assign" : "unassign") : append && kind !== "html" ? "replace" : (mode ?? "replace");
    const text = fill(t(APPLIED[key]), {
      field: key === "append" ? fieldLabel(proposal.field) : fieldTitle(proposal.field),
      tag: newValue,
    });
    outcome = (
      <p className="proposal-done proposal-outcome" role="status">
        <span>{text}</span> {renderRef(proposal.workItemId, "done")}
        {key === "assign" && fill(t("chat.proposalAppliedAssignTo"), { name })}
      </p>
    );
  } else if (status === "rejected") {
    outcome = <p className="proposal-done proposal-outcome proposal-tone">{t("chat.proposalRejected")}</p>;
  }

  /** One read: the value (or null on error) — saves the revision and shows the warning. */
  function read(): Promise<string | null> {
    setCurrent({ state: "loading" });
    return onReadCurrent!(proposal.workItemId, proposal.field).then(
      (r) => {
        const { value, rev } = typeof r === "string" ? { value: r, rev: undefined } : r;
        revRef.current = rev;
        if (mountedRef.current) {
          // Only rich text fields are HTML; title, state and priority are plain text. The images show as badges.
          setCurrent({ state: "loaded", text: kind === "html" ? htmlToText(tokenizeImages(value)) : value });
          if (richReplace && RICH.test(value)) setRich(true);
          if (richReplace) setImages(placeImages(markdownToHtml(newValue), value));
        }
        return value;
      },
      (e: unknown) => {
        revRef.current = undefined;
        if (mountedRef.current) setCurrent({ state: "error", noUrl: (e as Error)?.message === t("chat.noAdoUrl") });
        return null;
      },
    );
  }

  function loadCurrent(): void {
    // Only one read at a time.
    if (readingRef.current || !onReadCurrent) return;
    readingRef.current = true;
    void read().then(() => {
      readingRef.current = false;
    });
  }

  /** Apply. Replace in rich fields reads first: rich content or images that are lost and that haven't
   * been shown yet → a warning and a second click ("Apply anyway"); a failed read → no write. */
  function approve(): void {
    if (invalidEdit) return;
    if (!richReplace || confirm) return onApprove(revRef.current, editedValue ?? chosen);
    if (checking === true) return;
    // The warnings are kept apart: a shown formatting warning doesn't count for images, and vice versa.
    const warnedRich = rich;
    const warnedImages = (images?.lost ?? 0) > 0;
    setChecking(true);
    void read().then((value) => {
      if (!mountedRef.current) return;
      // "failed": the read error shows even with Show current closed.
      setChecking(value === null ? "failed" : false);
      if (value === null) return;
      if ((RICH.test(value) && !warnedRich) || (placeImages(markdownToHtml(newValue), value).lost > 0 && !warnedImages)) setConfirm(true);
      else onApprove(revRef.current, chosen);
    });
  }

  function toggleCurrent(): void {
    if (showCurrent) {
      setShowCurrent(false);
      return;
    }
    setShowCurrent(true);
    // Read again on every open (the field may have changed).
    loadCurrent();
  }

  const applying = status === "applying";
  const failed = current.state === "error" && (change || showCurrent || checking === "failed") && (
    <p className="chat-error" role="alert">
      {t(current.noUrl ? "chat.noAdoUrl" : "chat.currentFailed")}
    </p>
  );

  return (
    <ProposalMessage>
      <div className={done ? `proposal is-done${status === "rejected" ? " is-rejected" : ""}` : "proposal"} data-status={status}>
        <div className="proposal-head">
          <h3 className="proposal-title">
            <AiLabel /> <span>{heading}</span> {chip}
          </h3>
          {outcome ?? (
            <span className={append || mode === "add" ? "proposal-badge" : "proposal-badge is-replace"}>
              {t(BADGES[mode ?? "replace"])}
            </span>
          )}
        </div>

        {editable ? (
          <>
            {failed}
            {/* Current → suggested; the suggested title is edited in place (click it). */}
            <div className="proposal-change is-edit">
              {current.state === "loaded" && (
                <>
                  <del className="proposal-tone">{current.text || "–"}</del> <span aria-hidden="true">→</span>{" "}
                </>
              )}
              {done ? (
                <strong className="proposal-new">{chosen}</strong>
              ) : (
                <input
                  className="proposal-edit proposal-new"
                  aria-label={`${t("chat.becomes")} ${fieldLabel(proposal.field).replace(/^the /, "")}`}
                  value={chosen}
                  disabled={status !== "idle"}
                  onInput={(e) => setChosen(e.currentTarget.value)}
                />
              )}
            </div>
            {invalidEdit && (
              <p className="chat-error" role="alert">
                {t("chat.editInvalidTitle")}
              </p>
            )}
          </>
        ) : change ? (
          <>
            {failed}
            <p className="proposal-change">
              {current.state === "loaded" && (
                <>
                  <del className="proposal-tone">{shown(current.text) || (person ? none : "–")}</del>{" "}
                  <span aria-hidden="true">→</span>{" "}
                </>
              )}
              <strong className="proposal-new">{person ? (newValue ? name : none) : shown(chosen)}</strong>
              {person && name !== newValue && (
                <>
                  {" "}
                  <span className="proposal-tone">{newValue}</span>
                </>
              )}
            </p>
            {kind === "state" && !done && proposal.allowed && proposal.allowed.length > 0 && (
              <ValueChoice
                label={fieldTitle(proposal.field)}
                value={chosen}
                allowed={proposal.allowed}
                disabled={status !== "idle"}
                onChange={setChosen}
              />
            )}
          </>
        ) : append || kind === "tags" ? (
          <>
            {append && <p className="proposal-tone proposal-existing">{t("chat.existingContent")}</p>}
            <div className="proposal-addition" role="group" aria-label={t("chat.additionLabel")}>
              <span className="proposal-addition-mark" aria-hidden="true">
                {mode === "remove" ? "−" : "+"}
              </span>
              {/* An addition gets no images (the markers are removed on write): count 0 shows no badges. */}
              {kind === "html" ? <FormattedValue text={newValue} count={0} /> : <span className="proposal-value">{newValue}</span>}
            </div>
          </>
        ) : (
          <>
            {/* Current | Suggested side by side (stacked when narrow). The current value is read on demand. */}
            <div className="proposal-diff">
              <div className="proposal-diff-col">
                <p className="proposal-diff-label">{t("chat.currentCol")}</p>
                <p className="proposal-meta">
                  <span className="proposal-note">{t("chat.proposalReplaceNote")}</span>
                  {onReadCurrent && !done && (
                    <button type="button" className="btn-link" aria-expanded={showCurrent} onClick={toggleCurrent}>
                      {t(showCurrent ? "chat.hideCurrent" : "chat.showCurrent")}
                    </button>
                  )}
                </p>
                {failed}
                {showCurrent && current.state === "loading" && (
                  <p className="proposal-tone" role="status">
                    {t("chat.loadingCurrent")}
                  </p>
                )}
                {showCurrent && current.state === "loaded" && (
                  <CurrentValue text={current.text} expanded={expanded} onExpand={() => setExpanded(true)} />
                )}
              </div>
              <div className="proposal-diff-col is-new">
                <p className="proposal-diff-label">{t("chat.suggestedCol")}</p>
                <blockquote className="proposal-quote">
                  {/* Only rich text fields get here (the title is current → new): the suggestion as it's written. */}
                  <FormattedValue text={newValue} count={images?.count} />
                </blockquote>
              </div>
            </div>
            {!done && rich && (
              <p className="chat-error" role="alert">
                {t("chat.richWarning")}
              </p>
            )}
            {!done && !!images?.lost && (
              <p className="chat-error" role="alert">
                {images.lost === 1 ? t("chat.imageLostOne") : fill(t("chat.imageLostMany"), { n: images.lost })}
              </p>
            )}
          </>
        )}

        {error && (
          <p className="chat-error" role="alert">
            {error}
          </p>
        )}
        {!done && status !== "uncertain" && (
          <Actions
            busy={applying}
            blocked={checking === true || invalidEdit}
            approveLabel={confirm ? t("chat.approveAnyway") : undefined}
            onApprove={approve}
            onReject={onReject}
          />
        )}
      </div>
    </ProposalMessage>
  );
}

function CurrentValue({ text, expanded, onExpand }: { text: string; expanded: boolean; onExpand: () => void }) {
  // Clip on code points, not UTF-16 units (emoji aren't split in two).
  const chars = Array.from(text);
  const truncated = !expanded && chars.length > CURRENT_PREVIEW_CHARS;
  return (
    <div className="proposal-current" role="group" aria-label={t("chat.currentLabel")}>
      {text === "" ? (
        <span className="proposal-tone">{t("chat.currentEmpty")}</span>
      ) : (
        <del>{withImageChips(truncated ? `${chars.slice(0, CURRENT_PREVIEW_CHARS).join("")}…` : text, imageLabel)}</del>
      )}
      {truncated && (
        <button type="button" className="btn-link" onClick={onExpand}>
          {t("chat.showMore")}
        </button>
      )}
    </div>
  );
}

/** Only suggestions that can be approved become cards: a known field, an allowed mode and
 * a valid value — the same rules as the engine and the write. */
export function approvable(p: ChatProposal | null): ChatProposal | null {
  if (!p) return null;
  const newValue = fieldProposalValue(p.field, p.mode ?? "replace", p.newValue);
  if (newValue === null) return null;
  return { ...p, newValue, ...(p.allowed ? { allowed: p.allowed.slice(0, MAX_ALLOWED_STATES) } : {}) };
}

/** The trace turn after a successful field change — sent along in the history so that
 * the model knows the outcome. The templates are recognized by the engine's history-window.ts. */
/** `title`: the title as it ended up (from the write's response), so the assistant doesn't repeat the old one. */
export function fieldTrace(p: ChatProposal, title?: string): string {
  const kind = proposalFieldKind(p.field);
  const id = p.workItemId;
  if (kind === "tags") {
    return fill(t(p.mode === "remove" ? "chat.traceTagRemoved" : "chat.traceTagAdded"), { tag: p.newValue, id });
  }
  if (kind === "person") {
    return p.newValue
      ? fill(t("chat.traceAssigned"), { id, name: p.displayName || p.newValue })
      : fill(t("chat.traceUnassigned"), { id });
  }
  if (kind === "state" || kind === "priority" || kind === "path") {
    return fill(t("chat.traceChanged"), { field: fieldTitle(p.field), id, value: p.newValue });
  }
  if (kind === "text") {
    const value = title ?? (p.mode === "append" ? "" : p.newValue);
    return fill(t(value ? "chat.traceChanged" : "chat.traceReplaced"), { field: fieldTitle(p.field), id, value });
  }
  const key = p.mode === "append" ? "chat.traceAppended" : "chat.traceReplaced";
  return fill(t(key), { field: fieldLabel(p.field), id });
}


/** One of the allowed values: buttons for few values, otherwise a combobox without a free value. */
export function ValueChoice(props: {
  label: string;
  value: string;
  allowed: readonly string[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const options = props.allowed.map((value) => ({ value }));
  const shared = { label: props.label, value: props.value, options, disabled: props.disabled, onChange: props.onChange };
  return props.allowed.length <= CHOICE_BUTTONS_MAX ? <ChoiceButtons {...shared} /> : <OptionPicker {...shared} />;
}

/** The field card with the rules in the lazy chunk: invalid suggestion → no card; Apply gives the
 * normalized suggestion and its trace turn to ChatPanel (which handles the write). */
export function CheckedFieldCard({
  proposal,
  onApprove,
  onInvalid,
  ...rest
}: Omit<FieldProposalCardProps, "onApprove"> & {
  onApprove: (rev: number | undefined, normalized: ChatProposal, traceFor: (title?: string) => string) => void;
  onInvalid?: () => void;
}) {
  const normalized = approvable(proposal);
  useInvalid(!normalized, onInvalid);
  if (!normalized) return null;
  return (
    <FieldProposalCard
      {...rest}
      proposal={normalized}
      onApprove={(rev, value) => {
        // Only an allowed value (State) or an edited title, normalized again,
        // can replace the suggestion's; everything else writes the suggestion.
        const edited = proposalFieldKind(normalized.field) === "text" ? fieldProposalValue(normalized.field, "replace", value) : null;
        const replacement = normalized.allowed?.includes(value) ? value : edited;
        const p = replacement && replacement !== normalized.newValue ? { ...normalized, newValue: replacement } : normalized;
        onApprove(rev, p, (title) => fieldTrace(p, title));
      }}
    />
  );
}
