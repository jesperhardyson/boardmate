import type { ReactNode } from "react";
import { useRef, useState } from "preact/hooks";
import { t } from "../i18n/en-help";
import { CardsIcon, FieldIcon, ListIcon, SearchIcon } from "../ui/icons";
import {
  CHANGELOG_URL,
  DOC_LINKS,
  DOCS_URL,
  SOURCE_CODE_URL,
  SUPPORT_EMAIL,
  type HelpLink,
  type HelpRow,
  type HelpSection,
  type HelpTargetView,
} from "./help-content";
import { filterHelp } from "./help-search";
import "./help.css";

export interface HelpViewProps {
  onOpenView: (view: HelpTargetView) => void;
  /** Send feedback (a host dialog); hidden without it. */
  onFeedback?: () => void;
  /** The extension's version; hidden when it isn't known. */
  version?: string;
  sourceCodeUrl?: string;
}

const SECTION_ICONS: Record<HelpSection["id"], ReactNode> = {
  hub: <ListIcon />,
  workitem: <FieldIcon />,
  boards: <CardsIcon />,
};

/** Leaves the hub: a new tab, so the chat stays, marked with ↗ (as in the hub's menu). */
function OutLink({ href, label, text = label }: { href: string; label: string; text?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label} ${t("help.newTab")}`}>
      {text} ↗
    </a>
  );
}

function Row({ row, onOpenView }: { row: HelpRow; onOpenView: HelpViewProps["onOpenView"] }) {
  return (
    <li className="help-row">
      <div className="help-row-text">
        <div className="help-row-title">
          <span className="help-row-name">{row.title}</span>
          {row.where && <span className="help-where">{row.where}</span>}
        </div>
        <p className="help-row-desc">{row.description}</p>
      </div>
      {row.view ? (
        <button
          type="button"
          className="help-arrow"
          aria-label={t("help.open", { title: row.title })}
          onClick={() => onOpenView(row.view!)}
        >
          →
        </button>
      ) : (
        row.href && (
          <OutLink href={row.href} label={t("help.guideFor", { title: row.title })} text={t("help.guide")} />
        )
      )}
    </li>
  );
}

function LinkGroup({ title, links }: { title: string; links: HelpLink[] }) {
  return (
    <section className="help-group">
      <h2>{title}</h2>
      <ul>
        {links.map((l) => (
          <li key={l.href}>
            <OutLink href={l.href} label={l.title} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Help in the hub: what Boardmate can do, ordered by where it lives in Azure DevOps, and the way onward when stuck. */
export function HelpView({ onOpenView, onFeedback, version, sourceCodeUrl = SOURCE_CODE_URL }: HelpViewProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const result = filterHelp(query);
  const noResults = result.searching && result.count === 0;
  const q = query.trim();

  function clear() {
    setQuery("");
    inputRef.current?.focus();
  }

  return (
    <div className="help-page">
      <header className="help-header">
        <h1>{t("help.title")}</h1>
        <p>{t("help.lead")}</p>
      </header>

      <label className="fp-search help-search">
        <SearchIcon />
        <input
          ref={inputRef}
          type="search"
          value={query}
          placeholder={t("help.search")}
          aria-label={t("help.search")}
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") clear();
          }}
        />
        {query && (
          <button type="button" className="help-clear" aria-label={t("help.clear")} onClick={clear}>
            ×
          </button>
        )}
      </label>

      {/* Always in the page: a screen reader only announces changes to a live region that already exists. */}
      <p className="help-status" role="status">
        {result.searching &&
          (noResults
            ? t("help.resultNone", { q })
            : t(result.count === 1 ? "help.result" : "help.results", { n: result.count, q }))}
      </p>

      <div className="help-columns">
        <div className="help-main">
          {noResults && (
            <div className="help-empty">
              <h2>{t("help.emptyTitle")}</h2>
              <p>{t("help.emptyHint")}</p>
              <div className="help-empty-actions">
                <OutLink href={DOCS_URL} label={t("help.browseDocs")} />
                <button type="button" className="help-text-button" onClick={() => onOpenView("chat")}>
                  {t("help.askChat")} <span aria-hidden="true">→</span>
                </button>
              </div>
            </div>
          )}
          {result.sections.map((s) => (
            <section key={s.id} className="help-section">
              <div className="help-section-head">
                <span className="help-section-icon">{SECTION_ICONS[s.id]}</span>
                <h2>{s.title}</h2>
                <span className="help-section-how">{s.how}</span>
              </div>
              <ul className="help-rows">
                {s.rows.map((r) => (
                  <Row key={r.title} row={r} onOpenView={onOpenView} />
                ))}
              </ul>
              {s.note && <p className="help-note">{s.note}</p>}
            </section>
          ))}
        </div>

        <aside className="help-aside">
          {result.stuck.length > 0 && <LinkGroup title={t("help.stuck")} links={result.stuck} />}
          {(noResults || result.docs.length > 0) && (
            <LinkGroup title={t("help.docs")} links={noResults ? DOC_LINKS : result.docs} />
          )}
          <section className="help-group">
            <h2>{t("help.stillNeed")}</h2>
            {onFeedback && (
              <button type="button" className="btn-ghost help-feedback" onClick={onFeedback}>
                {t("help.feedback")}
              </button>
            )}
            <p className="help-email">
              {t("help.orEmail")} <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
            </p>
          </section>
          {result.about && (
            <section className="help-group">
              <div className="help-about-title">
                <h2>{t("help.about")}</h2>
                {version && <span className="help-where">{t("help.version", { version })}</span>}
              </div>
              <ul>
                <li>
                  <OutLink href={CHANGELOG_URL} label={t("help.changelog")} />
                </li>
                {sourceCodeUrl && (
                  <li>
                    <OutLink href={sourceCodeUrl} label={t("help.sourceCode")} />
                  </li>
                )}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
