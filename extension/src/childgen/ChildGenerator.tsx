import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  MAX_TITLE_LENGTH,
  type ChildSuggestion,
  type CreateChildResult,
  type CreateChildrenResponse,
  type SseChunk,
  type TypePair,
  type WorkItemRef,
} from "@boardmate/shared";
import { fill, t } from "../i18n/en-childgen";
import { combineFocus, focusPresetsFor, similarChild } from "./focus-presets";
import { markdownToHtml } from "@boardmate/shared/src/markdown-html";
import { textToHtml } from "@boardmate/shared/src/html";
import { MarkdownPreview } from "../ui/markdown-preview";
import { isProjectOffError } from "../api/project-off";
import { ProjectOffNotice } from "../ui/ProjectOffNotice";
import "./childgen-extra.css";

export interface ChildGeneratorProps {
  projectId: string;
  parentId: number;
  parentType: string;
  typePairs: TypePair[];
  generate: (childType: string, focus: string, signal: AbortSignal) => AsyncIterable<SseChunk>;
  create: (childType: string, items: ChildSuggestion[]) => Promise<CreateChildrenResponse>;
  /** Link to a created work item (opens in a new tab). If missing, #id shows as text. */
  workItemUrl?: (id: number) => string | undefined;
  /** Type name → ADO category (controls the focus buttons). Missing (not read) → the general set. */
  typeCategories?: Record<string, string>;
  /** Boardmate is off for the project: the notice, and Generate and the focus box are disabled. */
  projectOff?: boolean;
  /** The project settings page, for the off notice's link. */
  settingsUrl?: string;
  /** In the sidebar's Break down tab: the tab names it, so no heading of its own (the AI label stays). */
  embedded?: boolean;
  /** At least one child was created (the sidebar then says to refresh the board). */
  onCreated?: () => void;
}

interface SuggestionRow extends ChildSuggestion {
  key: number;
  checked: boolean;
  /** An existing child with a similar title (the suggestion is then unchecked from the start). */
  similarTo?: WorkItemRef;
  /** The test steps table is expanded (T3). */
  open?: boolean;
}

let nextKey = 0;

const HUES = ["blue", "green", "amber", "red"] as const;

/** A stable color per type name — no hard-coded types (process template agnostic). */
function hueFor(type: string): (typeof HUES)[number] {
  let h = 0;
  for (const ch of type) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length]!;
}

/** The type's ADO icon isn't in this entry: a colored square with the first letter. */
function TypeIcon({ type }: { type: string }) {
  return (
    <span className="cg-type-icon" data-hue={hueFor(type)} aria-hidden="true">
      {Array.from(type.trim())[0]?.toUpperCase() ?? "?"}
    </span>
  );
}

interface DescriptionProps {
  value: string;
  label: string;
  onInput: (v: string) => void;
}

/** The description: a borderless text box that grows with the content. */
function GrowingTextarea({ value, label, onInput, autoFocus, onBlur }: DescriptionProps & { autoFocus?: boolean; onBlur?: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  useLayoutEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, []);
  return (
    <textarea
      ref={ref}
      className="cg-desc"
      rows={1}
      aria-label={label}
      value={value}
      onInput={(e) => onInput(e.currentTarget.value)}
      onBlur={onBlur}
    />
  );
}

/**
 * Markdown becomes formatting when the child is created: such a description shows formatted (as it's written)
 * and becomes the text box on click, with the preview below while editing. Plain text is just the text box.
 */
function Description(props: DescriptionProps) {
  const [editing, setEditing] = useState(false);
  if (markdownToHtml(props.value) === textToHtml(props.value)) return <GrowingTextarea {...props} />;
  const preview = <MarkdownPreview text={props.value} className="md-preview cg-md" />;
  if (editing) {
    return (
      <>
        <GrowingTextarea {...props} autoFocus onBlur={() => setEditing(false)} />
        {preview}
      </>
    );
  }
  return (
    <div
      role="button"
      tabIndex={0}
      className="cg-md-edit"
      aria-label={props.label}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        setEditing(true);
      }}
    >
      {preview}
    </div>
  );
}

export function ChildGenerator({
  parentType,
  typePairs,
  generate,
  create,
  workItemUrl,
  typeCategories,
  projectOff,
  settingsUrl,
  embedded,
  onCreated,
}: ChildGeneratorProps) {
  const relevantPairs = typePairs.filter((p) => p.parentType === parentType);
  const childTypes = Array.from(new Set(relevantPairs.map((p) => p.childType)));
  const [selectedChildType, setSelectedChildType] = useState(childTypes[0] ?? "");
  const [focus, setFocus] = useState("");
  const [focusChips, setFocusChips] = useState<string[]>([]);
  const presets = focusPresetsFor(
    typeCategories && Object.hasOwn(typeCategories, selectedChildType) ? typeCategories[selectedChildType] : undefined,
  );
  const [suggestions, setSuggestions] = useState<SuggestionRow[]>([]);
  const [generating, setGenerating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [results, setResults] = useState<CreateChildResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createBlocked, setCreateBlocked] = useState(false);
  // The type the suggestions were actually generated for — the chips can change afterwards,
  // but the batch must be created as the type it was generated as.
  const [generatedChildType, setGeneratedChildType] = useState("");
  const genRef = useRef(0);
  const ctrlRef = useRef<AbortController | null>(null);
  const createRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmSeen = useRef(false);
  // A call answered "not enabled" (api/project-off.ts): the same as projectOff.
  const [offSeen, setOffSeen] = useState(false);
  const off = projectOff || offSeen;

  // Abort a running generation when the tab unmounts — otherwise
  // the AI call (and its cost) keeps running for nobody.
  useEffect(() => () => ctrlRef.current?.abort(), []);

  // The confirmation in the footer takes focus (Cancel, the safe choice); closed → back to Create.
  useEffect(() => {
    if (confirmOpen) {
      confirmSeen.current = true;
      cancelRef.current?.focus();
    } else if (confirmSeen.current) {
      confirmSeen.current = false;
      // Only if focus fell with the confirmation (Cancel); if it's on a checkbox or title, it's left.
      const el = document.activeElement;
      if (!el || el === document.body) createRef.current?.focus();
    }
  }, [confirmOpen]);

  const head = (
    <div className="cg-head">
      {embedded ? (
        <span />
      ) : (
        <div>
          <h2 className="cg-heading">{t("childgen.title")}</h2>
          <p className="cg-subtitle">{t("childgen.subtitle")}</p>
        </div>
      )}
      {/* The AI label is always shown (security rule 7). */}
      <span className="ai-badge" data-testid="ai-badge">
        <span aria-hidden="true">✦ </span>
        {t("childgen.aiBadge")}
      </span>
    </div>
  );

  // Off for the project: the notice, and the focus box and Generate greyed out (not hidden).
  if (off) {
    return (
      <div className="dt-page-wide childgen">
        {head}
        <ProjectOffNotice href={settingsUrl} />
        <div className="cg-focus-row">
          <input id="childgen-focus" type="text" aria-label={t("childgen.focusLabel")} placeholder={t("childgen.focusPlaceholder")} disabled />
          <button type="button" className="btn-primary" disabled aria-disabled="true">
            <span aria-hidden="true">✦ </span>
            {t("childgen.generate")}
          </button>
        </div>
      </div>
    );
  }

  if (relevantPairs.length === 0) {
    return <p className="dt-note">{t("childgen.noTypePairs")}</p>;
  }

  async function runGenerate(): Promise<void> {
    ctrlRef.current?.abort();
    const controller = new AbortController();
    ctrlRef.current = controller;
    const myGen = ++genRef.current;
    const childTypeForRun = selectedChildType;
    let existing: WorkItemRef[] = [];
    setGenerating(true);
    setResults(null);
    setSuggestions([]);
    setConfirmOpen(false);
    setError(null);
    setCreateBlocked(false);
    try {
      for await (const chunk of generate(childTypeForRun, combineFocus(focusChips, focus), controller.signal)) {
        if (myGen !== genRef.current) return;
        if (chunk.type === "existing" && chunk.existing) {
          existing = chunk.existing;
        } else if (chunk.type === "suggestions" && chunk.suggestions) {
          setGeneratedChildType(childTypeForRun);
          setSuggestions(
            chunk.suggestions.map((s) => {
              const similarTo = similarChild(s.title, existing);
              return { ...s, key: nextKey++, checked: !similarTo, ...(similarTo ? { similarTo } : {}) };
            }),
          );
        } else if (isProjectOffError(chunk)) {
          setOffSeen(true);
        } else if (chunk.type === "error") {
          setError(chunk.message ?? t("error.generic"));
        }
      }
    } finally {
      if (myGen === genRef.current) setGenerating(false);
    }
  }

  // Every change of selection or text closes the confirmation: it only applies to
  // exactly what was shown (the magnitude and the validation are recalculated).
  const update = (key: number, patch: Partial<SuggestionRow>) => {
    setConfirmOpen(false);
    setSuggestions((prev) => prev.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  };

  const checkedItems = suggestions.filter((s) => s.checked);
  const allChecked = suggestions.length > 0 && checkedItems.length === suggestions.length;
  const titleTooLong = checkedItems.some((s) => s.title.length > MAX_TITLE_LENGTH);
  const magnitude = { n: checkedItems.length, type: generatedChildType };
  const forCount = (s: string) => fill(s.split("|")[magnitude.n === 1 ? 0 : 1] ?? s, magnitude);

  async function confirmCreate(): Promise<void> {
    // Second lock: never create an empty, invalid or blocked selection.
    if (checkedItems.length === 0 || titleTooLong || createBlocked || creating) {
      setConfirmOpen(false);
      return;
    }
    confirmSeen.current = false; // focus follows the result, not back to Create
    setConfirmOpen(false);
    setCreating(true);
    setError(null);
    try {
      const response = await create(
        generatedChildType,
        checkedItems.map(({ title, description, steps }) => ({ title, description, ...(steps?.length ? { steps } : {}) })),
      );
      setResults(response.results);
      if (response.results.some((r) => r.status === "created")) onCreated?.();
    } catch (e) {
      if (isProjectOffError(e)) {
        // Refused before anything was created: the notice instead of an error.
        setOffSeen(true);
        return;
      }
      // The outcome is unknown (for example a network error mid-create) — block
      // resending the same batch instead of risking duplicates.
      setError(e instanceof Error ? e.message : t("error.generic"));
      setCreateBlocked(true);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="dt-page-wide childgen">
      {head}

      <div className="cg-settings">
        <p className="cg-label" id="cg-type-label">
          {t("childgen.typeLabel")}
        </p>
        <div className="cg-chips" role="radiogroup" aria-labelledby="cg-type-label">
          {childTypes.map((ct) => (
            <label key={ct} className={`cg-chip${ct === selectedChildType ? " is-on" : ""}`}>
              <input
                type="radio"
                className="sr-only"
                name="childgen-type"
                value={ct}
                checked={ct === selectedChildType}
                onChange={() => {
                  setSelectedChildType(ct);
                  setFocusChips([]); // the set depends on the type
                }}
              />
              <TypeIcon type={ct} />
              {ct}
            </label>
          ))}
        </div>

        <label className="cg-label" htmlFor="childgen-focus">
          {t("childgen.focusLabel")}
        </label>
        <div className="cg-chips cg-focus-chips" role="group" aria-label={t("childgen.focusChips")}>
          {presets.map((p) => {
            const on = focusChips.includes(p);
            return (
              <button
                key={p}
                type="button"
                className={`cg-chip${on ? " is-on" : ""}`}
                aria-pressed={on ? "true" : "false"}
                onClick={() => setFocusChips((prev) => (on ? prev.filter((x) => x !== p) : [...prev, p]))}
              >
                {p}
              </button>
            );
          })}
        </div>
        <div className="cg-focus-row">
          <input
            id="childgen-focus"
            type="text"
            placeholder={t("childgen.focusPlaceholder")}
            value={focus}
            onInput={(e) => setFocus(e.currentTarget.value)}
          />
          <button type="button" className="btn-primary" disabled={generating} onClick={() => void runGenerate()}>
            <span aria-hidden="true">✦ </span>
            {t("childgen.generate")}
          </button>
        </div>
        {generating ? (
          <p className="chat-status cg-generating" role="status" data-testid="childgen-generating">
            <span className="dt-spinner" />
            {t("childgen.generating")}
          </p>
        ) : null}
      </div>

      {error ? <p className="chat-error">{error}</p> : null}

      {generating && suggestions.length === 0 ? (
        <div className="cg-list" aria-hidden="true" data-testid="childgen-skeleton">
          {[0, 1, 2].map((i) => (
            <div key={i} className="cg-sug cg-skel">
              <span className="cg-skel-line cg-skel-title" />
              <span className="cg-skel-line" />
              <span className="cg-skel-line cg-skel-short" />
            </div>
          ))}
        </div>
      ) : null}

      {results ? (
        <div className="cg-results">
          {results.map((r, i) => {
            const ok = r.status === "created";
            const href = ok && r.id != null ? workItemUrl?.(r.id) : undefined;
            return (
              <div key={i} className={`childgen-result${ok ? "" : " is-failed"}`}>
                <span className={`childgen-result-status${ok ? " cg-result-ok" : ""}`}>
                  <span className="cg-result-mark" aria-hidden="true">
                    {ok ? "✓ " : "✕ "}
                  </span>
                  {t(ok ? "childgen.created" : "childgen.failed")}
                </span>
                {ok && r.id != null ? (
                  href ? (
                    <a className="cg-result-id" href={href} target="_blank" rel="noopener noreferrer">
                      #{r.id}
                    </a>
                  ) : (
                    <span className="cg-result-id">#{r.id}</span>
                  )
                ) : null}
                <span className="childgen-result-title">{r.title}</span>
                {!ok && r.error ? <span className="cg-result-error">{r.error}</span> : null}
              </div>
            );
          })}
        </div>
      ) : suggestions.length > 0 ? (
        <>
          <div className="cg-listhead">
            <span>{fill(t("childgen.count"), { n: suggestions.length })}</span>
            <button
              type="button"
              className="btn-link"
              onClick={() => {
                setConfirmOpen(false);
                setSuggestions((prev) => prev.map((p) => ({ ...p, checked: !allChecked })));
              }}
            >
              {t(allChecked ? "childgen.deselectAll" : "childgen.selectAll")}
            </button>
          </div>
          <p className="dt-hint cg-disclaimer" data-testid="ai-disclaimer">
            {t("ai.disclaimer")}
          </p>

          <div className="cg-list">
            {suggestions.map((s) => (
              <div key={s.key} className={`cg-sug${s.checked ? " is-on" : " is-off"}`}>
                <input
                  type="checkbox"
                  className="cg-check"
                  aria-label={fill(t("childgen.pick"), { title: s.title })}
                  checked={s.checked}
                  onChange={(e) => update(s.key, { checked: e.currentTarget.checked })}
                />
                <TypeIcon type={generatedChildType} />
                <div className="cg-sug-main">
                  <input
                    type="text"
                    className="cg-title"
                    aria-label={t("childgen.titleField")}
                    value={s.title}
                    onInput={(e) => update(s.key, { title: e.currentTarget.value })}
                  />
                  <Description
                    value={s.description}
                    label={t("childgen.descField")}
                    onInput={(description) => update(s.key, { description })}
                  />
                  {s.steps?.length ? (
                    <>
                      <button type="button" className="btn-link cg-steps-toggle" aria-expanded={!!s.open} onClick={() => update(s.key, { open: !s.open })}>
                        {s.steps.length === 1 ? t("childgen.step") : fill(t("childgen.steps"), { n: s.steps.length })}
                        <span aria-hidden="true">{s.open ? " ▴" : " ▾"}</span>
                      </button>
                      {s.open && (
                        <table className="cg-steps">
                          <thead>
                            <tr>
                              <th>{t("childgen.stepNo")}</th>
                              <th>{t("childgen.stepAction")}</th>
                              <th>{t("childgen.stepExpected")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {s.steps.map((st, i) => (
                              <tr key={i}>
                                <td>{i + 1}</td>
                                <td>{st.action}</td>
                                <td>{st.expected || "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </>
                  ) : null}
                  {s.similarTo ? (
                    <p className="dt-hint cg-similar">
                      {fill(t("childgen.similar"), { id: s.similarTo.id, title: s.similarTo.title })}
                    </p>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          {suggestions.some((s) => s.steps?.length) && <p className="dt-hint">{t("childgen.stepsNote")}</p>}

          <div className="cg-foot">
            {confirmOpen ? (
              <>
                <p className="cg-foot-text">{forCount(t("childgen.confirmCreate"))}</p>
                <div className="btn-row">
                  <button type="button" className="btn-primary" onClick={() => void confirmCreate()}>
                    {t("childgen.confirm")}
                  </button>
                  <button type="button" className="btn-ghost" ref={cancelRef} onClick={() => setConfirmOpen(false)}>
                    {t("preview.cancel")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="cg-foot-text">
                  <span>{fill(t("childgen.selected"), { k: checkedItems.length, n: suggestions.length })}</span>
                  {titleTooLong ? <p className="chat-error">{t("childgen.titleTooLong")}</p> : null}
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  ref={createRef}
                  disabled={checkedItems.length === 0 || creating || createBlocked || titleTooLong}
                  onClick={() => setConfirmOpen(true)}
                >
                  {forCount(t("childgen.createN"))}
                </button>
              </>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
