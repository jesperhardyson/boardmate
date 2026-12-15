import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { templateVariables, type WorkItemRef } from "@boardmate/shared";
import type { StoredPromptTemplate } from "./template-store";
import type { PromptPreview } from "@boardmate/shared/src/ai/engine/prompts/prompt-preview";
import { MentionPopup, optionId, type MentionOption } from "../chat/MentionPopup";
import { fill, t } from "../i18n/en-templates-panel";
import { t as tsv } from "../i18n/en";
import type { TemplateOps } from "./TemplatesPanel";

// Trial run in the edit drawer (lazy chunk): choose a work item with the chat's # search (the most recent work items before anything
// is typed), show in order what's sent to the AI and then the response. Nothing is saved and nothing is written to the work item.

export interface TemplateTrialProps {
  /** The template the draft describes; null = name or instruction missing. */
  draft: StoredPromptTemplate | null;
  /** The draft differs from the saved template. */
  dirty: boolean;
  /** The project context; undefined = loading. */
  context: string | undefined;
  ops: Pick<TemplateOps, "onPreview" | "onPreviewRun" | "suggestWorkItems" | "recentWorkItems">;
}

interface RunState {
  id: number;
  /** The template that was trial run (the result doesn't follow later changes in the draft). */
  sent: StoredPromptTemplate;
  sentDirty: boolean;
  data?: PromptPreview;
  answer: string;
  error?: string;
  running: boolean;
}

const MAX_QUERY = 60;
const LIST_ID = "td-trial-list";
const excerpt = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n).trimEnd()} …` : s);

export function TemplateTrial({ draft, dirty, context, ops }: TemplateTrialProps) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<WorkItemRef | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [options, setOptions] = useState<MentionOption[]>([]);
  const [recent, setRecent] = useState<ReadonlyMap<number, WorkItemRef>>(new Map());
  const [run, setRun] = useState<RunState | null>(null);
  const abort = useRef<AbortController | null>(null);

  const live = useRef(true);
  const recentAsked = useRef(false);
  useEffect(
    () => () => {
      live.current = false;
      abort.current?.abort();
    },
    [],
  );

  /** The most recent work items are fetched when the search box gets focus; an error only leaves the search. */
  function loadRecent(): void {
    if (recentAsked.current) return;
    recentAsked.current = true;
    ops.recentWorkItems().then(
      (items) => live.current && setRecent(new Map(items.map((i) => [i.id, i]))),
      () => {},
    );
  }

  const query = useMemo(() => text.replace(/^#/, "").trim().slice(0, MAX_QUERY), [text]);
  const suggest = useMemo(() => (q: string) => ops.suggestWorkItems(q), [ops]);

  function pick(o: MentionOption | undefined): void {
    if (!o?.item) return;
    setPicked(o.item);
    setText(fill(t("trial.picked"), { id: o.item.id, title: o.item.title }));
    setOpen(false);
  }

  async function start(): Promise<void> {
    if (!draft || !picked) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    const id = picked.id;
    setRun({ id, sent: draft, sentDirty: dirty, answer: "", running: true });
    const update = (change: Partial<RunState>) => {
      if (!ctrl.signal.aborted) setRun((r) => (r ? { ...r, ...change } : r));
    };
    try {
      const data = await ops.onPreview(draft, id);
      update({ data });
      let answer = "";
      for await (const chunk of ops.onPreviewRun(draft, id, ctrl.signal)) {
        if (ctrl.signal.aborted) return;
        if (chunk.type === "delta") update({ answer: (answer += chunk.text) });
        else if (chunk.type === "error") update({ error: chunk.message });
      }
    } catch (e) {
      update({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      update({ running: false });
    }
  }

  const sent = run?.sent;
  const vars = sent ? templateVariables(sent.system, sent.example ?? "") : null;
  const varCount = vars ? vars.fixed.length + vars.fields.length : 0;
  const ctx = context?.trim() ?? "";

  return (
    <div className="td-trial-body">
      <div className="td-trial-row">
        <div className="td-combo">
          <label className="sr-only" htmlFor="td-trial-input">
            {t("trial.pick")}
          </label>
          <input
            id="td-trial-input"
            type="text"
            role="combobox"
            aria-expanded={open && options.length > 0}
            aria-controls={LIST_ID}
            aria-autocomplete="list"
            aria-activedescendant={open && options.length > 0 ? optionId(LIST_ID, Math.min(active, options.length - 1)) : undefined}
            placeholder={t("trial.search")}
            value={text}
            onFocus={() => {
              loadRecent();
              // A chosen work item isn't searched again; type to change it.
              if (!picked) setOpen(true);
            }}
            onBlur={() => setOpen(false)}
            onInput={(e) => {
              setText(e.currentTarget.value);
              setPicked(null);
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setActive((a) => Math.min(a + 1, Math.max(options.length - 1, 0)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter" && open && options.length > 0) {
                e.preventDefault();
                pick(options[Math.min(active, options.length - 1)]);
              } else if (e.key === "Escape" && open) {
                e.stopPropagation();
                setOpen(false);
              }
            }}
          />
          {open && (
            <div className="td-trial-popup">
              {!query && recent.size > 0 && <p className="td-listbox-group">{t("trial.recent")}</p>}
              <MentionPopup
                listId={LIST_ID}
                label={t("trial.pick")}
                trigger="#"
                query={query}
                refs={recent}
                suggest={suggest}
                active={active}
                onOptions={setOptions}
                onPick={pick}
              />
            </div>
          )}
        </div>
        <button type="button" className="td-run" disabled={!draft || !picked || !!run?.running} onClick={() => void start()}>
          {run?.running ? t("trial.running") : t("trial.run")}
        </button>
      </div>
      {!draft && <p className="ps-muted">{t("trial.needDraft")}</p>}

      {run && (
        <div className="td-trial-result" aria-live="polite">
          <p className="ps-label">{t("trial.order")}</p>
          <div className="td-step">
            <div className="td-step-head">
              <span>{t("trial.context")}</span>
              <span className="ps-muted">{ctx ? fill(t("trial.contextChars"), { n: ctx.length.toLocaleString() }) : t("trial.contextNone")}</span>
            </div>
            {ctx && <p className="td-step-text">{excerpt(ctx)}</p>}
          </div>
          <div className="td-step">
            <div className="td-step-head">
              <span>{t("trial.instruction")}</span>
              {run.sentDirty && <span className="td-unsaved">{t("trial.unsaved")}</span>}
            </div>
            {sent && <p className="td-step-text">{excerpt(sent.system)}</p>}
          </div>
          <div className="td-step">
            <div className="td-step-head">
              <span>{fill(t("trial.data"), { id: run.id })}</span>
              <span className="ps-muted">
                {varCount === 0 ? t("trial.dataVarsNone") : varCount === 1 ? t("trial.dataVarsOne") : fill(t("trial.dataVars"), { n: varCount })}
              </span>
            </div>
            {vars && varCount > 0 && <p className="td-step-text">{[...vars.fixed, ...vars.fields.map((f) => `field:${f}`)].map((v) => `{{${v}}}`).join(", ")}</p>}
            {run.data && (
              <details>
                <summary>{t("trial.dataShow")}</summary>
                <p className="ps-muted">{fill(t("trial.size"), { chars: run.data.chars, tokens: run.data.approxTokens })}</p>
                <pre>{run.data.user}</pre>
              </details>
            )}
          </div>
          {run.error && (
            <p className="chat-error" role="alert">
              {fill(t("trial.error"), { msg: run.error })}
            </p>
          )}
          {(run.answer || run.running) && (
            // Rendered like a suggestion card (S6b): the label says nothing is saved.
            <div className="td-answer">
              <span className="td-answer-label">
                {t("trial.answer")} <span className="td-ai-badge">{tsv("ai.badge")}</span>
              </span>
              <pre>{run.answer || t("trial.running")}</pre>
              <p className="ps-muted">{tsv("ai.disclaimer")}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
