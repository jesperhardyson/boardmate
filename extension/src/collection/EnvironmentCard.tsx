import { fill, t } from "../i18n/en-org";
import { allOk, type EnvironmentReport, type ProbeRow } from "./environment-check";

// The Environment card (lazy chunk): Services or Server, and whether the collection, Search and Analytics are there.
// Unknown is its own state: a probe that couldn't run never shows ✓ and never shows "Missing".

export interface EnvironmentCardProps {
  environment: { kind: "services" | "server"; name: string };
  /** undefined = the probes are still running. */
  report: EnvironmentReport | undefined;
  /** The card's section, so the setup checklist can move to it. */
  sectionRef?: (el: HTMLElement | null) => void;
}

type RowId = keyof EnvironmentReport;

/** One sentence on what a missing or couldn't-be-checked row means; undefined for ok. */
function why(id: RowId, row: ProbeRow, scope: string): string | undefined {
  if (row.state === "ok") return undefined;
  if (row.state === "missing") {
    if (row.reason === "unsupportedVersion") return t("env.why.unsupportedVersion");
    return t(id === "analytics" ? "env.why.analyticsMissing" : "env.why.searchMissing");
  }
  switch (row.reason) {
    case "notLoaded":
      // Nothing ran: said once, on the first row.
      return id === "reach" ? t("env.why.notLoaded") : undefined;
    case "notAllowed":
      return t("env.why.notAllowed");
    case "status":
      return fill(t("env.why.status"), { status: row.status ?? "" });
    case "notChecked":
      // Only reach is "not checked" when the page's address is unknown; the others when reach failed.
      return fill(t(id === "reach" ? "env.why.noAddress" : "env.why.notChecked"), { scope });
    default:
      return t("env.why.network");
  }
}

export function EnvironmentCard({ environment, report, sectionRef }: EnvironmentCardProps) {
  const { kind, name } = environment;
  const scope = t(`scope.${kind}`);
  const heading = name ? fill(t(`env.head.${kind}`), { name }) : t(`env.headNoName.${kind}`);
  const rows: { id: RowId; label: string }[] = [
    { id: "reach", label: t(`env.reach.${kind}`) },
    { id: "search", label: t("env.search") },
    { id: "analytics", label: t("env.analytics") },
  ];
  return (
    <section className="org-env" aria-label={t("env.title")} tabIndex={-1} ref={sectionRef}>
      <h2>{heading}</h2>
      {/* One live region for the whole card, so a screen reader hears "Checking …" once, not once per row. */}
      <p className="sr-only" role="status">
        {report ? "" : t("env.checking")}
      </p>
      {report && allOk(report) ? (
        <p className="org-env-ok">
          <span className="org-env-mark is-ok" aria-hidden="true">
            ✓
          </span>
          {t("env.allOk")}
        </p>
      ) : (
        <ul className="org-env-rows">
          {rows.map(({ id, label }) => {
            const row = report?.[id];
            const sentence = row && why(id, row, scope);
            return (
              <li key={id} className="org-env-row">
                <span className="org-env-name">{label}</span>
                {!row ? (
                  <span className="dt-spinner org-env-spin" aria-hidden="true" />
                ) : row.state === "ok" ? (
                  <span className="org-env-state is-ok">
                    <span aria-hidden="true">✓</span>
                    <span className="sr-only">{t("env.ok")}</span>
                  </span>
                ) : (
                  <span className={`org-env-state ${row.state === "missing" ? "is-missing" : "is-unknown"}`}>
                    {t(row.state === "missing" ? "env.missing" : "env.unknown")}
                  </span>
                )}
                {sentence && <p className="org-env-why">{sentence}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
