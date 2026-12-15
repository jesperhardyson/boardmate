import { t } from "../i18n/en-templates-panel";

export interface TemplatesHelpProps {
  /** Opens the editor with the example template. */
  onUseExample: () => void;
  /** The hub's Project context; without the link the text stays without it. */
  projectContextUrl?: string;
}

/** "How templates work" in the project's Prompt templates (lazy chunk): six cards and the example template. */
export function TemplatesHelp({ onUseExample, projectContextUrl }: TemplatesHelpProps) {
  return (
    <div className="tp-help-body">
      <p>{t("help.lead")}</p>
      <div className="tp-help-grid">
        <section>
          <h4>{t("help.order")}</h4>
          <p>{t("help.orderText")}</p>
          <p>{t("help.orderList")}</p>
        </section>
        <section>
          <h4>{t("help.input")}</h4>
          <ol>
            <li>
              <strong>{t("help.input1")}</strong>{" "}
              {projectContextUrl && (
                <a href={projectContextUrl} target="_blank" rel="noopener noreferrer">
                  {t("help.input1Link")} <span aria-hidden="true">↗</span>
                </a>
              )}
            </li>
            <li>{t("help.input2")}</li>
            <li>{t("help.input3")}</li>
          </ol>
        </section>
        <section>
          <h4>{t("help.safety")}</h4>
          <p>{t("help.safetyText")}</p>
        </section>
        <section>
          <h4>{t("help.vars")}</h4>
          <p>{t("help.varsText")}</p>
        </section>
        <section>
          <h4>{t("help.format")}</h4>
          <p>{t("help.formatText")}</p>
        </section>
        <section>
          <h4>{t("help.tips")}</h4>
          <p>{t("help.tipsText")}</p>
        </section>
      </div>
      <div className="tp-help-example">
        <button type="button" className="btn-ghost" onClick={onUseExample}>
          {t("help.example")}
        </button>
        <span className="ps-muted">{t("help.exampleText")}</span>
      </div>
    </div>
  );
}
