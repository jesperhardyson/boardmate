import { useEffect, useRef, useState } from "preact/hooks";
import { brandMark } from "../ui/brand";
import { SaveBar } from "../ui/SaveBar";
import { useSaveAction } from "../ui/use-save-action";
import { fill, t, type ContextStringKey } from "../i18n/en-context";
import "./project-context.css";

export interface ProjectContextTabProps {
  initialText: string;
  onSave: (text: string) => Promise<void>;
}

/** The "project-rules" quality check truncates the context here (shared/src/ai/engine/insights/analyze-prompt.ts).
 * The chat and the field panel have no limit; this is the only real one. */
export const INSIGHTS_CONTEXT_CHARS = 6000;
const WARN_AT = INSIGHTS_CONTEXT_CHARS * 0.9;

/** Example categories in the help. "Add" inserts the heading and an empty bullet (`template`). */
const EXAMPLES: [title: ContextStringKey, example: ContextStringKey][] = [
  ["context.exTeams", "context.exTeamsExample"],
  ["context.exSystems", "context.exSystemsExample"],
  ["context.exDone", "context.exDoneExample"],
  ["context.exWay", "context.exWayExample"],
  ["context.exAvoid", "context.exAvoidExample"],
];
export const CONTEXT_EXAMPLES = EXAMPLES.map(([titleKey, exampleKey]) => {
  const title = t(titleKey);
  return { title, example: t(exampleKey), template: `${title}:\n- …` };
});

/** Inserts `block` at `pos` with a blank line against existing text on both sides. */
function insertBlock(text: string, pos: number, block: string): { text: string; caret: number } {
  const before = text.slice(0, pos);
  const after = text.slice(pos);
  const lead = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = after === "" || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const head = before + lead + block;
  return { text: head + trail + after, caret: head.length };
}

export function ProjectContextTab({ initialText, onSave }: ProjectContextTabProps) {
  const [text, setText] = useState(initialText);
  // What is ACTUALLY saved: the status shouldn't say "saved" while you
  // write a new, unsaved draft.
  const [saved, setSaved] = useState(initialText);
  const { state, save } = useSaveAction(async () => {
    await onSave(text);
    setSaved(text);
  });
  const ref = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  const dirty = text !== saved;
  const count = text.length;

  // After "Add": focus back in the field with the caret after the inserted block.
  useEffect(() => {
    const ta = ref.current;
    if (caret.current === null || !ta) return;
    ta.focus();
    ta.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [text]);

  function add(template: string): void {
    // Without a caret in the field (never focused) the block goes last.
    const pos = ref.current?.selectionEnd ?? text.length;
    const next = insertBlock(text, pos, template);
    caret.current = next.caret;
    setText(next.text);
  }

  return (
    <div className="context-tab">
      <div className="context-head">
        <img className="dt-avatar" src={brandMark()} alt="" width={40} height={40} />
        <div>
          <h2>{t("context.title")}</h2>
          <p className="dt-subtitle">{t("context.subtitle")}</p>
        </div>
      </div>

      <div className="context-grid">
        <div className="context-editor">
          <div className="context-labelrow">
            <label htmlFor="context-text">{t("context.label")}</label>
            <span className={`context-saved${saved.trim() ? " is-on" : ""}`}>
              {saved.trim() ? t("context.saved") : t("context.noneSaved")}
            </span>
          </div>
          <textarea
            id="context-text"
            ref={ref}
            rows={14}
            placeholder={t("context.placeholder")}
            value={text}
            aria-describedby="context-meta"
            onInput={(e) => setText(e.currentTarget.value)}
          />
          <div id="context-meta" className="context-meta">
            <span>{fill(t("context.characters"), { n: count.toLocaleString() })}</span>
            {dirty && <span className="context-dirty">{t("context.unsaved")}</span>}
          </div>
          {count >= WARN_AT && (
            <p className="dt-note dt-warning">
              {fill(t("context.limitWarning"), { n: INSIGHTS_CONTEXT_CHARS.toLocaleString("en-US") })}
            </p>
          )}
          <SaveBar state={dirty && state.status === "saved" ? { status: "idle" } : state} onSave={save} />
        </div>

        <aside className="context-help" aria-labelledby="context-help-title">
          <h3 id="context-help-title">{t("context.helpTitle")}</h3>
          <p className="dt-hint">{t("context.helpHint")}</p>
          <ul>
            {CONTEXT_EXAMPLES.map((ex) => (
              <li key={ex.title}>
                <div>
                  <strong>{ex.title}</strong>
                  <span>{ex.example}</span>
                </div>
                <button type="button" className="btn-ghost" aria-label={fill(t("context.addLabel"), { title: ex.title })} onClick={() => add(ex.template)}>
                  {t("context.add")}
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
