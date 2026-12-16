import { fill, t } from "../i18n/en-org";
import { activeFor, overviewCells, type OrgScope, type Overview } from "./org-overview";
import { SectionSkeleton } from "../ui/SectionSkeleton";

// The project overview (lazy chunk): read-only, one row per project. On follows the draft in
// Which projects; the rest is what the project itself has turned on.

export interface ProjectOverviewProps {
  /** undefined = loading, null = couldn't be read (the error in `error`). */
  overview: Overview | null | undefined;
  error?: string;
  scope: OrgScope;
  /** "organization" or "collection": the page's wording. */
  scopeWord: string;
  /** The project's Boardmate settings; undefined = the ADO address couldn't be resolved (no link). */
  projectLink: (projectName: string) => string | undefined;
}

const COLUMNS = ["active", "insights", "generator", "sources", "templates"] as const;

export function ProjectOverview({ overview, error, scope, scopeWord, projectLink }: ProjectOverviewProps) {
  if (overview === undefined) {
    return <SectionSkeleton label={t("overview.loading")} />;
  }
  if (overview === null) {
    return (
      <p className="chat-error" role="alert">
        {fill(t("overview.failed"), { error: error ?? "" })}
      </p>
    );
  }
  if (overview.rows.length === 0) return <p className="ps-muted">{fill(t("overview.empty"), { scope: scopeWord })}</p>;
  return (
    <div className="ps-stack">
      <p className="ps-muted">{fill(t("overview.intro"), { scope: scopeWord })}</p>
      <div className="org-table-wrap">
        <table className="org-table">
          <caption className="sr-only">{t("overview.caption")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("overview.project")}</th>
              {COLUMNS.map((c) => (
                <th key={c} scope="col">
                  {t(`overview.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {overview.rows.map((row) => {
              const cells = overviewCells(row, activeFor(scope, row), scopeWord);
              const href = projectLink(row.name);
              return (
                <tr key={row.id}>
                  <th scope="row">
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {row.name} <span aria-hidden="true">↗</span>
                        <span className="sr-only"> {t("overview.newTab")}</span>
                      </a>
                    ) : (
                      row.name
                    )}
                  </th>
                  {COLUMNS.map((c) => (
                    <td key={c} className={!row.facts && c === "insights" ? "org-unreadable" : undefined}>
                      {cells[c]}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {overview.total > overview.rows.length && (
        <p className="ps-muted">{fill(t("overview.capped"), { n: overview.rows.length, total: overview.total })}</p>
      )}
    </div>
  );
}
