import { fill, t } from "../i18n/en-org-setup";
import type { SetupState } from "./setup-checklist";

export interface SetupChecklistProps {
  state: SetupState;
  /** Opens and shows the step's section (0 = AI connection, 1 = Which projects, 2 = the Environment card). */
  onOpen: (step: 0 | 1 | 2) => void;
}

/** The organization page's first-run checklist (S1, lazy chunk): three steps, "n of 3 done" and a progress bar. */
export function SetupChecklist({ state, onOpen }: SetupChecklistProps) {
  const steps = [
    { title: t("setup.ai"), sub: t("setup.aiSub") },
    { title: t("setup.scope"), sub: t("setup.scopeSub") },
    { title: t("setup.env"), sub: t("setup.envSub") },
  ];
  const next = state.done.indexOf(false);
  return (
    <section className="org-setup" aria-label={t("setup.title")}>
      <div className="org-setup-head">
        <h2>{t("setup.title")}</h2>
        <span className="org-setup-count">{fill(t("setup.progress"), { n: state.count })}</span>
        <span className="org-setup-bar" aria-hidden="true">
          <span style={{ width: `${Math.round((state.count / steps.length) * 100)}%` }} />
        </span>
      </div>
      <ol className="org-setup-steps">
        {steps.map((s, i) => {
          const done = state.done[i]!;
          return (
            <li key={i} className={`org-setup-step${done ? " is-done" : i === next ? " is-next" : ""}`}>
              <button type="button" className="org-setup-open" onClick={() => onOpen(i as 0 | 1 | 2)}>
                <span className="org-setup-mark" aria-hidden="true">
                  {done ? "✓" : i + 1}
                </span>
                <span className="org-setup-text">
                  <span className="org-setup-title">{s.title}</span>
                  <span className="org-setup-sub">{s.sub}</span>
                  <span className="sr-only">{t(done ? "setup.done" : "setup.todo")}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
