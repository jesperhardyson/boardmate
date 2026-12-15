import { useEffect, useRef, useState } from "preact/hooks";
import { brandMark } from "../ui/brand";
import { SaveBar } from "../ui/SaveBar";
import { useSaveAction } from "../ui/use-save-action";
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
const EXAMPLES: [title: string, example: string][] = [
  ["Teams and ownership", "Team Payments owns the checkout flow and invoices."],
  ["Systems and abbreviations", "CP = the customer portal."],
  ["Acceptance criteria and Definition of Done", "Write the criteria as Given/When/Then."],
  ["Way of working", "Two-week sprints; we use Story, Task and Bug."],
  ["Keep in mind and avoid", "Keep answers short. Never suggest new Epics."],
];
export const CONTEXT_EXAMPLES = EXAMPLES.map(([title, example]) => ({ title, example, template: `${title}:\n- …` }));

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
          <h2>Project context</h2>
          <p className="dt-subtitle">
            Text the assistant always reads in this project's chat and field suggestions. It applies to everyone in
            the project and is sent to the AI model: don't write passwords, keys or personal data.
          </p>
        </div>
      </div>

      <div className="context-grid">
        <div className="context-editor">
          <div className="context-labelrow">
            <label htmlFor="context-text">Instructions for the assistant</label>
            <span className={`context-saved${saved.trim() ? " is-on" : ""}`}>
              {saved.trim() ? "Context saved" : "No project context saved yet"}
            </span>
          </div>
          <textarea
            id="context-text"
            ref={ref}
            rows={14}
            placeholder="Empty so far. Write freely or add an example."
            value={text}
            aria-describedby="context-meta"
            onInput={(e) => setText(e.currentTarget.value)}
          />
          <div id="context-meta" className="context-meta">
            <span>{count.toLocaleString()} characters</span>
            {dirty && <span className="context-dirty">Unsaved changes</span>}
          </div>
          {count >= WARN_AT && (
            <p className="dt-note dt-warning">
              The project rules quality check only reads the first 6,000 characters.
            </p>
          )}
          <SaveBar state={dirty && state.status === "saved" ? { status: "idle" } : state} onSave={save} />
        </div>

        <aside className="context-help" aria-labelledby="context-help-title">
          <h3 id="context-help-title">What can you write?</h3>
          <p className="dt-hint">Short, specific rules work best; the text is sent with every question.</p>
          <ul>
            {CONTEXT_EXAMPLES.map((ex) => (
              <li key={ex.title}>
                <div>
                  <strong>{ex.title}</strong>
                  <span>{ex.example}</span>
                </div>
                <button type="button" className="btn-ghost" aria-label={`Add ${ex.title}`} onClick={() => add(ex.template)}>
                  Add
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
