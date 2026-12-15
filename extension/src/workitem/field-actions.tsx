import type { ComponentChildren } from "preact";
import type { ComponentType } from "react";
import { useEffect, useRef, useState } from "preact/hooks";
import type { TemplateFormat, UsedVariables } from "@boardmate/shared";
import type { FieldRunChunk, FieldWriter, TargetKind } from "./apply";
import { PromptLibrary, type PromptLibraryProps, type PromptLibraryTemplate } from "../prompts/PromptLibrary";
import { fill, t } from "../i18n/en-panel";
import { Spinner } from "../ui/Spinner";
import { ProjectOffNotice } from "../ui/ProjectOffNotice";
import type { OpenResultDialog } from "./result-dialog-config";
import { PlayIcon } from "../ui/icons";
import { openFeedback } from "../feedback-open";

export interface FieldActionTemplate extends PromptLibraryTemplate {
  /** Which form field this prompt writes its result to (the template's target). */
  refName: string;
  /** The target field's name in the form, for custom fields without a known display name. */
  fieldLabel?: string;
  /** The target field's kind; if missing, the response is written as escaped text. */
  targetKind?: TargetKind;
  /** The template's output format; missing = text. */
  format?: TemplateFormat;
  /** The variables the template uses — controls which form values are sent. */
  variables: UsedVariables;
  /** Several targets: all writable on the type; refName is the first. */
  targetFields?: TargetField[];
  /** The template only shows text (refName ""): nothing is written, the response can be copied. */
  textOnly?: boolean;
}

/** One of the target fields in a multi-field template. */
export interface TargetField {
  refName: string;
  fieldLabel?: string;
  targetKind?: TargetKind;
}

type FocusView = typeof import("./focus-view");
/** The focus view (lazy chunk), shared by every panel in the iframe once loaded. */
let focusView: FocusView | undefined;
let focusViewLoading: Promise<FocusView> | undefined;
/** Loads the focus view once per iframe (the panel and the run in index.tsx share it); an error may be retried. */
export function loadFocusView(): Promise<FocusView> {
  focusViewLoading ??= import("./focus-view").then(
    (m) => (focusView = m),
    (e: unknown) => {
      focusViewLoading = undefined;
      throw e;
    },
  );
  return focusViewLoading;
}

export type FieldRun = (refName: string, signal: AbortSignal, templateId?: string) => AsyncIterable<FieldRunChunk>;

/** Stands in front of a run until this user has an AI connection, then gives the run that uses it. */
export type RunGate = ComponentType<{ onCancel: () => void; children: (run: FieldRun) => ComponentChildren }>;

export interface FieldActionsProps {
  templates: FieldActionTemplate[];
  run: FieldRun;
  /** Wraps each run; without it, `run` starts at once. */
  runGate?: RunGate;
  writer: FieldWriter;
  /** Reads the field's current value in the form (HTML or text) for the Original tab. If missing: only Suggestion. */
  readCurrent?: (refName: string) => Promise<string>;
  /** The project has a context that /complete follows → muted badge (not clickable). */
  hasProjectContext?: boolean;
  /** The project's template management page (opens in a new tab); if missing, the menu option is hidden. */
  manageUrl?: string;
  /** Insights at the top of the More actions menu (see PromptLibrary). */
  insights?: PromptLibraryProps["insights"];
  /** Runs a template from outside ("Write suggestion" in Insights); a new `key` per request. */
  startRequest?: { templateId: string; key: number };
  /** ADO's root URL: "Based on" pages are only linked under it (like the chat's source chips). */
  orgUrl?: string;
  /** Boardmate is off for the project: the notice (linking to manageUrl) and the AI buttons are disabled. */
  projectOff?: boolean;
  /** Opens a long single-field result in the wide result dialog (a host dialog); without it, results stay in the panel. */
  openResultDialog?: OpenResultDialog;
  /** A Test Case (the type has Steps): the row that opens the test steps dialog; "dirty" = the form has unsaved changes. */
  testSteps?: { mode: "write" | "improve"; onOpen: () => Promise<"dirty" | "opened"> };
}

/** The Steps row at the top of the list: opens the test steps dialog (a host dialog), or says to save first. */
function StepsRow({ mode, onOpen, disabled }: NonNullable<FieldActionsProps["testSteps"]> & { disabled: boolean }) {
  const [dirty, setDirty] = useState(false);
  const title = t(mode === "write" ? "steps.write" : "steps.improve");
  return (
    <div className="fp-group">
      <div className="fp-row">
        <span className="fp-title">{title}</span>
        <span className="fp-chip">{t("steps.field")}</span>
        <button
          type="button"
          className="btn-play"
          aria-label={fill(t("panel.run"), { title })}
          disabled={disabled}
          aria-disabled={disabled}
          onClick={() => void onOpen().then((r) => setDirty(r === "dirty"), () => {})}
        >
          <PlayIcon />
        </button>
      </div>
      {dirty && (
        <p className="dt-note" role="status">
          {t("steps.saveFirst")}
        </p>
      )}
    </div>
  );
}

export function FieldActions({
  templates,
  run,
  writer,
  readCurrent,
  hasProjectContext,
  manageUrl,
  insights,
  startRequest,
  orgUrl,
  projectOff,
  openResultDialog,
  testSteps,
  runGate: Gate,
}: FieldActionsProps) {
  // A call answered "not enabled" (api/project-off.ts): the same as projectOff.
  const [offSeen, setOffSeen] = useState(false);
  const off = projectOff || offSeen;
  const [active, setActive] = useState<FieldActionTemplate | null>(null);
  /** A new run each start, so starting again (Write suggestion in Insights) remounts the run view. */
  const [runSeq, setRunSeq] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  /** The template whose Run button gets focus when the list shows again. */
  const returnTo = useRef<string | null>(null);
  // The focus view loads right after the first paint (the list doesn't need it).
  const [view, setView] = useState<FocusView | "failed" | undefined>(focusView);

  useEffect(() => {
    if (focusView) return;
    let live = true;
    loadFocusView().then(
      (m) => {
        if (live) setView(m);
      },
      (e: unknown) => {
        console.error("Boardmate: couldn't load a lazy part", e);
        if (live) setView("failed");
      },
    );
    return () => {
      live = false;
    };
  }, []);

  // Back in the list: focus on the Run button for the template that ran.
  useEffect(() => {
    if (active || !returnTo.current) return;
    const id = returnTo.current;
    returnTo.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>(".btn-play") ?? [];
    Array.from(buttons).find((b) => b.dataset.id === id)?.focus();
  }, [active]);

  // "Write suggestion" in Insights: the same run as a click on the template, once per key.
  const startedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!startRequest || off || startedRef.current === startRequest.key) return;
    startedRef.current = startRequest.key;
    const template = templates.find((x) => x.id === startRequest.templateId);
    if (template) start(template);
  }, [startRequest?.key]);

  function start(template: FieldActionTemplate): void {
    setActive(template);
    setRunSeq((n) => n + 1);
  }

  function leave(): void {
    returnTo.current = active?.id ?? null;
    setActive(null);
  }

  /** Off for the project (a call's answer): back to the list, which shows the notice. */
  function blocked(): void {
    setOffSeen(true);
    leave();
  }

  return (
    <div className="fp-panel">
      {hasProjectContext && (
        <p className="panel-context-badge" title={t("context.activeTitle")}>
          {t("context.active")}
        </p>
      )}
      {off && <ProjectOffNotice href={manageUrl} />}
      {/* The list is hidden (keeps search and scroll) while the focus view shows. */}
      <div ref={listRef} hidden={active != null}>
        <PromptLibrary
          templates={templates}
          manageUrl={manageUrl}
          insights={insights}
          disabled={off}
          insightsDisabled={off}
          onSelect={start}
          pinned={testSteps && <StepsRow {...testSteps} disabled={off} />}
          onFeedback={() => void openFeedback("field-panel").catch(() => {})}
        />
      </div>
      {active &&
        typeof view === "object" &&
        (() => {
          const RunView = view.RunView;
          const runView = (r: FieldRun) => (
            <RunView
              key={runSeq}
              template={active}
              run={r}
              writer={writer}
              readCurrent={readCurrent}
              orgUrl={orgUrl}
              openResultDialog={openResultDialog}
              onLeave={leave}
              onBlocked={blocked}
            />
          );
          return Gate ? (
            <Gate key={runSeq} onCancel={leave}>
              {runView}
            </Gate>
          ) : (
            runView(run)
          );
        })()}
      {active && view === undefined && <Spinner />}
      {active && view === "failed" && (
        <p role="alert" className="chat-error">
          {t("error.generic")}{" "}
          <button type="button" className="btn-link" onClick={leave}>
            {t("run.back")}
          </button>
        </p>
      )}
    </div>
  );
}
