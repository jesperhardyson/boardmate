import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { SourceRef } from "@boardmate/shared";
import { parseSections, sectionNames } from "@boardmate/shared/src/template-output";
import { placeImages } from "@boardmate/shared";
import { Preview, type RunStatus } from "./preview";
import { MultiProposal, type MultiField } from "./multi-proposal";
import { BuiltOn } from "./built-on";
import { applyToField, dropImageTokens, fieldValueFor } from "./apply";
import { fieldKind, fieldName } from "../prompts/field-kind";
import { t } from "../i18n/en-panel-run";
import { parseSource } from "../chat/chunk-shapes";
import { copyText } from "../chat/clipboard";
import { htmlToText } from "../ui/html-to-text";
import { PROJECT_OFF_CODE } from "../api/project-off";
import type { FieldActionsProps, FieldActionTemplate, TargetField } from "./field-actions";
import type { ResultDialogClose } from "./result-dialog-config";

/** The field names sent to the model and that the response's sections are matched against — the same in both. */
export function targetsFor(template: FieldActionTemplate): { ref: string; name: string }[] {
  return sectionNames(
    (template.targetFields ?? []).map((f) => ({
      ref: f.refName,
      name: fieldName({ feature: template.feature, refName: f.refName, fieldLabel: f.fieldLabel }),
    })),
  );
}

const isMulti = (t: FieldActionTemplate | null): t is FieldActionTemplate & { targetFields: TargetField[] } =>
  (t?.targetFields?.length ?? 0) >= 2;

/**
 * A result is "long" when it no longer fits the narrow panel (~300 px, about 40 characters a line) without
 * scrolling, so before and after can't be compared there: it opens in the result dialog with Current | Suggested side
 * by side. Short results (a title, a sentence or two) stay in the panel — a dialog for those is a detour.
 */
const LONG_CHARS = 280;
const LONG_LINES = 5;
export function isLongResult(proposal: string, formatted: boolean): boolean {
  const text = (formatted ? htmlToText(proposal) : proposal).trim();
  return text.length > LONG_CHARS || text.split("\n").filter((l) => l.trim()).length > LONG_LINES;
}

export interface RunViewProps
  extends Pick<FieldActionsProps, "run" | "writer" | "readCurrent" | "orgUrl" | "openResultDialog"> {
  template: FieldActionTemplate;
  /** Back to the list. */
  onLeave: () => void;
  /** A call answered "not enabled": the panel shows the notice instead of an error. */
  onBlocked: () => void;
}

/**
 * The run of one template (lazy chunk, with the focus view): streams the response, shows it in the panel and,
 * for a long single-field result, in the result dialog. Starts when it mounts; unmounting aborts the stream (for
 * example when ADO switches work items in the iframe), otherwise the AI call (and its cost) keeps running.
 */
export function RunView({ template, run, writer, readCurrent, orgUrl, openResultDialog, onLeave, onBlocked }: RunViewProps) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<RunStatus>("running");
  const [current, setCurrent] = useState<string | null | undefined>(undefined);
  /** Guidance instead of a suggestion (for example an empty field): no text to use. */
  const [notice, setNotice] = useState<string | null>(null);
  /** Error to show in the view: the engine's error message or a write the form refused. */
  const [error, setError] = useState<string | null>(null);
  // "Based on" (step C): the template's wiki pages and how many couldn't be read.
  const [builtOn, setBuiltOn] = useState<{ sources: SourceRef[]; unread: number } | null>(null);
  /** Several fields: the current value per field and the fields already applied. */
  const [currents, setCurrents] = useState<Record<string, string | null>>({});
  const [written, setWritten] = useState<ReadonlySet<string>>(new Set());
  /** Text only: the response has been copied. */
  const [copied, setCopied] = useState(false);
  /** Use in field went through: the save reminder, Undo and Done show (the reminder only after the write). */
  const [applied, setApplied] = useState(false);
  /** The fields' values before Use in field, for Undo (written back in reverse order). */
  const undoRef = useRef<{ refName: string; value: string }[]>([]);
  const genRef = useRef(0);
  const ctrlRef = useRef<AbortController | null>(null);
  /** The result dialog has been opened for this run (once per run). */
  const dialogRun = useRef(-1);

  useEffect(() => {
    void start();
    return () => ctrlRef.current?.abort();
  }, []);

  async function start(): Promise<void> {
    // Abort any running stream and invalidate its state updates.
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    const myGen = ++genRef.current;

    setText("");
    setStatus("running");
    setCurrent(undefined);
    setNotice(null);
    setError(null);
    setBuiltOn(null);
    setCurrents({});
    setWritten(new Set());
    setCopied(false);
    setApplied(false);
    undoRef.current = [];

    let acc = "";
    let noticed = false;
    let failed = false;
    try {
      for await (const chunk of run(template.refName, ctrl.signal, template.id)) {
        if (myGen !== genRef.current) return; // a newer start (or Stop) has taken over
        if (chunk.type === "notice") {
          noticed = true;
          setNotice(chunk.text);
        } else if (chunk.type === "sources") {
          // Untrusted as in the chat: only the right shape goes through (the link target is checked in BuiltOn).
          const sources = (chunk.sources ?? []).map(parseSource).filter((src) => src !== null);
          setBuiltOn({ sources, unread: chunk.unreadWikiPages ?? 0 });
        } else if (chunk.type === "delta" && chunk.text) {
          acc += chunk.text;
          setText(acc);
        } else if (chunk.type === "error" && chunk.code === PROJECT_OFF_CODE) {
          // Off for the project: back to the list, which shows the notice instead of an error.
          abortRun();
          onBlocked();
          return;
        } else if (chunk.type === "error") {
          failed = true;
          if (chunk.message) setError(chunk.message);
        }
      }
    } catch {
      // Without this catch the view gets stuck waiting forever — the stream generator
      // can throw (for example a network error midway), not just yield an error chunk.
      failed = true;
    }
    if (myGen !== genRef.current) return;
    setStatus(failed ? "incomplete" : "done");
    if (failed || noticed || !readCurrent || template.textOnly) return;
    if (isMulti(template)) {
      for (const f of template.targetFields) {
        readCurrent(f.refName).then(
          (value) => myGen === genRef.current && setCurrents((c) => ({ ...c, [f.refName]: value })),
          () => myGen === genRef.current && setCurrents((c) => ({ ...c, [f.refName]: null })),
        );
      }
      return;
    }
    // The current value is read when the response is done: that's what gets replaced.
    readCurrent(template.refName).then(
      (value) => myGen === genRef.current && setCurrent(value),
      () => myGen === genRef.current && setCurrent(null),
    );
  }

  /** Aborts the stream and invalidates its updates. */
  function abortRun(): void {
    ctrlRef.current?.abort();
    genRef.current++;
  }

  function stop(): void {
    abortRun();
    setStatus("incomplete");
  }

  /** Several fields: each section as it would be written, or null if the response lacks it. */
  const multiFields: MultiField[] = useMemo(() => {
    if (!isMulti(template) || status === "running") return [];
    const targets = targetsFor(template);
    const sections = parseSections(text, targets);
    return template.targetFields.map((f, i) => {
      const section = sections[f.refName];
      return {
        refName: f.refName,
        label: targets[i].name,
        // The image markers belong to the first target (the target field variable); in the other fields they're removed.
        proposal:
          section === undefined ? null
          : i === 0 ? fieldValueFor(section, template.format, f.targetKind)
          : dropImageTokens(fieldValueFor(section, template.format, f.targetKind)),
        current: currents[f.refName],
        formatted: f.targetKind !== "text" && f.targetKind !== "line",
      };
    });
  }, [status, text, currents]);

  /** The field's value in the form right now (the images are placed from it); read error → the value that was shown. */
  const readLive = (refName: string, shown: string | null | undefined): Promise<string> =>
    readCurrent ? readCurrent(refName).catch(() => shown ?? "") : Promise.resolve(shown ?? "");

  const errorText = (e: unknown) => (e instanceof Error ? e.message : t("error.generic"));

  /** Writes a multi-field section with the images from the field's current value; its old value is kept for Undo. */
  async function writeSection(refName: string, value: string): Promise<void> {
    const live = await readLive(refName, currents[refName]);
    await writer.setFieldValue(refName, placeImages(value, live).html);
    undoRef.current.push({ refName, value: live });
  }

  async function approveField(refName: string): Promise<void> {
    const f = multiFields.find((x) => x.refName === refName);
    const value = f?.proposal;
    if (!value?.trim() || written.has(refName)) return;
    await exclusive(async () => {
      setError(null);
      try {
        // The value is already converted for the field (fieldValueFor) — written as shown.
        await writeSection(refName, value);
      } catch (e) {
        setError(errorText(e));
        return null;
      }
      setWritten((w) => new Set([...w, refName]));
      return null;
    });
  }

  /** Text only: copy the response as shown; the view stays. */
  function copy(): void {
    if (!text.trim()) return;
    setError(null);
    copyText(text, (ok) => {
      if (!ok) {
        setError(t("run.copyFailed"));
        return;
      }
      setCopied(true);
    });
  }

  /**
   * One write at a time (Use in field, Undo, one field of several). A second call while one is in flight (a double
   * click, or the result dialog) gets the same result instead of writing again: a second Use in field would read the
   * value the first one wrote as the value "from before", and Undo would then write the suggestion back.
   */
  const inflight = useRef<Promise<string | null> | null>(null);
  const [busy, setBusy] = useState(false);
  function exclusive(fn: () => Promise<string | null>): Promise<string | null> {
    if (inflight.current) return inflight.current;
    setBusy(true);
    const p = fn().finally(() => {
      inflight.current = null;
      setBusy(false);
    });
    inflight.current = p;
    return p;
  }

  /** Use in field. Returns the error (also shown in the view), or null when the value was written. */
  function approve(): Promise<string | null> {
    return exclusive(approveNow);
  }

  async function approveNow(): Promise<string | null> {
    // A template that only shows text never writes (Copy goes via copy()).
    if (template.textOnly || !template.refName || applied) return null;
    abortRun();
    setError(null);
    try {
      if (isMulti(template)) {
        for (const f of multiFields) {
          if (f.proposal !== null && f.proposal.trim() && !written.has(f.refName)) {
            await writeSection(f.refName, f.proposal);
            // Fields already written aren't written again if a later one is refused and the user tries again.
            setWritten((w) => new Set([...w, f.refName]));
          }
        }
      } else {
        // Second line of defense against writing empty content — the view already
        // disables the button, but this protects regardless of how approve() is called.
        if (notice || !proposal.trim()) return null;
        const live = await readLive(template.refName, current);
        await applyToField(writer, template.refName, text, template.format, template.targetKind, live);
        undoRef.current = [{ refName: template.refName, value: live }];
      }
    } catch (e) {
      // Refused write (read-only/invalid): show the error and stay in the view.
      const message = errorText(e);
      setError(message);
      return message;
    }
    setApplied(true);
    return null;
  }

  /** Undo after Use in field: the fields get their values from before back; the suggestion shows again. */
  function undo(): Promise<string | null> {
    return exclusive(undoNow);
  }

  async function undoNow(): Promise<string | null> {
    setError(null);
    try {
      for (const { refName, value } of [...undoRef.current].reverse()) await writer.setFieldValue(refName, value);
    } catch {
      setError(t("run.undoFailed"));
      return t("run.undoFailed");
    }
    undoRef.current = [];
    setWritten(new Set());
    setApplied(false);
    return null;
  }

  function cancel(): void {
    abortRun();
    onLeave();
  }

  // What would be written to the field — the same value is previewed and written.
  const proposal = status !== "running" ? fieldValueFor(text, template.format, template.targetKind) : "";
  const formatted = template.targetKind !== "text" && template.targetKind !== "line";
  const shownField = isMulti(template) ? multiFields.map((f) => f.label).join(", ") || fieldName(template) : fieldName(template);

  // The dialog's buttons call the latest approve/undo/start (it stays open across the panel's renders).
  const latest = useRef({ approve, undo, start, cancel, onLeave, applied });
  latest.current = { approve, undo, start, cancel, onLeave, applied };

  // A long single-field result opens in the result dialog once it's done and the field's value is read.
  useEffect(() => {
    if (!openResultDialog || dialogRun.current === genRef.current || status !== "done" || current === undefined) return;
    if (notice || template.textOnly || isMulti(template) || !proposal.trim() || !isLongResult(proposal, formatted)) return;
    dialogRun.current = genRef.current;
    openResultDialog(
      {
        title: template.title,
        fieldName: shownField,
        current,
        proposal,
        formatted,
        use: () => latest.current.approve(),
        undo: () => latest.current.undo(),
      },
      (result) => {
        const l = latest.current;
        const r = result as ResultDialogClose | undefined;
        if (r === "rerun") void l.start();
        else if (r === "done" || l.applied) l.onLeave();
        else l.cancel();
      },
    );
  }, [status, current, notice, proposal]);

  return (
    <>
      {builtOn && <BuiltOn sources={builtOn.sources} unread={builtOn.unread} orgUrl={orgUrl} />}
      <Preview
        title={template.title}
        fieldName={shownField}
        kind={fieldKind(template)}
        text={text}
        proposal={proposal}
        formatted={formatted}
        stripTags={template.format === "formatted" && template.targetKind === "html"}
        status={status}
        current={current}
        notice={notice}
        error={error}
        applied={applied}
        busy={busy}
        onApprove={() => (template.textOnly ? copy() : void approve())}
        onCancel={cancel}
        onRerun={() => void start()}
        onStop={stop}
        onUndo={undoRef.current.length > 0 ? () => void undo() : undefined}
        onDone={onLeave}
        textOnly={template.textOnly}
        {...(template.textOnly ? { approveLabel: t(copied ? "run.copied" : "run.copy") } : {})}
        {...(isMulti(template)
          ? {
              content: <MultiProposal fields={multiFields} written={written} onApproveField={(ref) => void approveField(ref)} />,
              approveLabel: t("multi.applyAll"),
              approveDisabled: multiFields.every((f) => f.proposal === null),
            }
          : {})}
      />
      {/* Text only: the copy is announced to screen readers (the button's label changes too). */}
      {template.textOnly && (
        <p className="sr-only" role="status">
          {copied ? t("run.copied") : ""}
        </p>
      )}
    </>
  );
}
