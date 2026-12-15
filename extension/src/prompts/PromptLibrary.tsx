import { useEffect, useRef, useState } from "preact/hooks";
import type { ReactNode } from "react";
import { CardsIcon, ChatIcon, DotsIcon, ExternalIcon, ListIcon, PlayIcon, SearchIcon, SettingsIcon, StarIcon, WandIcon } from "../ui/icons";
import { fill, t as tr, type PanelStringKey } from "../i18n/en-panel";
import { FieldKindIcon, fieldKind, fieldName } from "./field-kind";
import { BoardmateMark } from "../ui/BoardmateMark";
import {
  browserStorage,
  loadPrefs,
  orderByRecent,
  saveCompact,
  saveFavorites,
  saveRecent,
  saveSort,
  withRun,
  type PrefsStorage,
  type SortMode,
} from "./prompt-prefs";

export type PromptProvenance = "standard" | "project" | "org";

export interface PromptLibraryTemplate {
  id: string;
  feature: string;
  title: string;
  description: string;
  provenance: PromptProvenance;
  /** The field the template writes to, if known (otherwise it follows from `feature`). Controls icon and field name. */
  refName?: string;
}

export interface PromptLibraryProps<T extends PromptLibraryTemplate = PromptLibraryTemplate> {
  templates: T[];
  /** Runs the template (the field panel then shows the run in its focus view). */
  onSelect: (template: T) => void;
  /** URL of the page where templates are managed. Without it, "Manage templates" is hidden. */
  manageUrl?: string;
  /** Storage for personal choices; the default is the browser's localStorage. */
  storage?: PrefsStorage;
  /** Insights at the top of the menu (only when it applies to the work item); with findings, also a pill in the header. */
  insights?: { detail: string; count: number | null; onOpen: () => void };
  /** Boardmate is off for the project: Run and the Insights row are greyed out (not hidden). */
  disabled?: boolean;
  /** The Insights row only (default: `disabled`); without a plan its free rule checks still work (phase 5). */
  insightsDisabled?: boolean;
  /** Rows pinned above the templates (the Test Case's Steps row). */
  pinned?: ReactNode;
  /** Send feedback (a host dialog) at the end of the More menu; hidden without it. */
  onFeedback?: () => void;
}

const PROVENANCE_LABEL: Record<PromptProvenance, PanelStringKey> = {
  standard: "provenance.standard",
  project: "provenance.project",
  org: "provenance.org",
};

/** Unique names for the sort radio group if several libraries are on the same page. */
let radioSeq = 0;

export function PromptLibrary<T extends PromptLibraryTemplate = PromptLibraryTemplate>({
  templates,
  onSelect,
  manageUrl,
  storage,
  insights,
  disabled,
  insightsDisabled = disabled,
  pinned,
  onFeedback,
}: PromptLibraryProps<T>) {
  const store = useRef<PrefsStorage | undefined>(undefined);
  if (store.current === undefined) store.current = storage ?? browserStorage();
  const [initial] = useState(() => loadPrefs(store.current));
  const [radioName] = useState(() => `dt-sort-${++radioSeq}`);
  const [query, setQuery] = useState("");
  const [compact, setCompact] = useState(initial.compact);
  const [sort, setSort] = useState<SortMode>(initial.sort);
  const [favorites, setFavorites] = useState(initial.favorites);
  const [recent, setRecent] = useState(initial.recent);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);

  // Close the menu on a click outside, when the window loses focus (a click outside
  // the iframe) and with Esc (focus back to the More actions button).
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: Event) => {
      if (!wrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      moreRef.current?.focus();
    };
    const onBlur = () => setMenuOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, [menuOpen]);


  function toggleFavorite(id: string): void {
    const next = favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id];
    setFavorites(next);
    saveFavorites(store.current, next);
  }

  function run(t: T): void {
    if (disabled) return;
    const next = withRun(recent, t.id, Date.now());
    setRecent(next);
    saveRecent(store.current, next);
    onSelect(t);
  }

  function chooseView(nextCompact: boolean): void {
    setCompact(nextCompact);
    saveCompact(store.current, nextCompact);
  }

  function chooseSort(next: SortMode): void {
    setSort(next);
    saveSort(store.current, next);
  }

  const q = query.trim().toLowerCase();
  const base = favoritesOnly ? templates.filter((t) => favorites.includes(t.id)) : templates;
  const ordered = sort === "recent" ? orderByRecent(base, recent) : base;
  const filtered = q
    ? ordered.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.feature.toLowerCase().includes(q) ||
          fieldName(t).toLowerCase().includes(q),
      )
    : ordered;

  const star = (t: T) => {
    const fav = favorites.includes(t.id);
    return (
      <button
        type="button"
        className={`btn-star${fav ? " is-on" : ""}`}
        aria-pressed={fav}
        aria-label={fill(tr(fav ? "panel.favRemove" : "panel.favAdd"), { title: t.title })}
        onClick={() => toggleFavorite(t.id)}
      >
        <span aria-hidden="true">{fav ? "★" : "☆"}</span>
      </button>
    );
  };
  const play = (t: T) => (
    <button
      type="button"
      className="btn-play"
      data-id={t.id}
      aria-label={fill(tr("panel.run"), { title: t.title })}
      disabled={disabled}
      aria-disabled={disabled}
      onClick={() => run(t)}
    >
      <PlayIcon />
    </button>
  );
  // "Cards" view (A): icon, bold title with star, muted description, pills and a round Run button.
  const card = (t: T) => (
    <div key={t.id} className="fp-card">
      <FieldKindIcon kind={fieldKind(t)} />
      <div className="fp-main">
        <div className="fp-top">
          <span className="fp-title">{t.title}</span>
          {star(t)}
        </div>
        <p className="fp-desc">{t.description}</p>
        <div className="fp-pills">
          <span className="fp-pill">{fieldName(t)}</span>
          <span className={`fp-pill${t.provenance !== "standard" ? " is-custom" : ""}`}>
            {tr(PROVENANCE_LABEL[t.provenance])}
          </span>
        </div>
      </div>
      {play(t)}
    </div>
  );

  // "List" view (C, the default): one row per template — name, field chip, star (shown on hover/focus or when on)
  // and Run; the description as a tooltip.
  const row = (t: T) => (
    <div key={t.id} className="fp-row" title={t.description}>
      <span className="fp-title">{t.title}</span>
      <span className="fp-chip">{fieldName(t)}</span>
      {star(t)}
      {play(t)}
    </div>
  );

  function list(): ReactNode {
    if (!compact) return filtered.map(card);
    // Favorites in their own group at the top (not when the list already shows only favorites).
    const favs = favoritesOnly ? [] : filtered.filter((t) => favorites.includes(t.id));
    if (favs.length === 0) return <div className="fp-group">{filtered.map(row)}</div>;
    const rest = filtered.filter((t) => !favorites.includes(t.id));
    return (
      <>
        <h3 className="fp-section">{tr("panel.favorites")}</h3>
        <div className="fp-group">{favs.map(row)}</div>
        {rest.length > 0 && (
          <>
            <h3 className="fp-section">{tr("panel.allTemplates")}</h3>
            <div className="fp-group">{rest.map(row)}</div>
          </>
        )}
      </>
    );
  }

  return (
    <div className="dt-prompt-library">
      {/* The compact header: the mark and name, Insights' findings as a pill, the More actions menu. */}
      <div className="fp-head">
        <BoardmateMark />
        <span className="fp-brand">{tr("panel.brand")}</span>
        {insights?.count ? (
          <button
            type="button"
            className="fp-insights"
            // The visible text first (label in name), then the findings in full for screen readers.
            aria-label={`${fill(tr("panel.insightsPill"), { n: insights.count })}, ${insights.detail}`}
            disabled={insightsDisabled}
            onClick={insights.onOpen}
          >
            {fill(tr("panel.insightsPill"), { n: insights.count })}
          </button>
        ) : null}
        <div className="more-wrap" ref={wrapRef}>
          <button
            type="button"
            className="fp-tool"
            ref={moreRef}
            aria-label={tr("panel.more")}
            title={tr("panel.more")}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <DotsIcon />
          </button>
          {menuOpen && (
            <div className="more-menu">
              {insights && (
                <>
                  <button
                    type="button"
                    className="more-menu-insights"
                    disabled={insightsDisabled}
                    aria-disabled={insightsDisabled}
                    onClick={() => {
                      setMenuOpen(false);
                      insights.onOpen();
                    }}
                  >
                    <WandIcon size={16} />
                    <span className="more-menu-insights-title grow">{tr("panel.insights")}</span>
                    {insights.count ? (
                      <>
                        {/* Short text for the eye, the full row for screen readers. */}
                        <span className="more-menu-insights-detail" aria-hidden="true">
                          {fill(tr("panel.insightsShort"), { n: insights.count })}
                        </span>
                        <span className="sr-only">{insights.detail}</span>
                      </>
                    ) : (
                      <span className="more-menu-insights-detail">{insights.detail}</span>
                    )}
                  </button>
                  <div className="more-menu-sep" />
                </>
              )}
              <p className="more-menu-label">{tr("panel.view")}</p>
              <div className="fp-seg" role="group" aria-label={tr("panel.view")}>
                <button type="button" className={compact ? "" : "is-on"} aria-pressed={!compact} onClick={() => chooseView(false)}>
                  <CardsIcon />
                  {tr("panel.viewCards")}
                </button>
                <button type="button" className={compact ? "is-on" : ""} aria-pressed={compact} onClick={() => chooseView(true)}>
                  <ListIcon />
                  {tr("panel.viewList")}
                </button>
              </div>
              <p className="more-menu-label">{tr("panel.sort")}</p>
              <div role="radiogroup" aria-label={tr("panel.sort")}>
                {(["default", "recent"] as const).map((mode) => (
                  <label key={mode} className="fp-radio">
                    <input
                      type="radio"
                      name={radioName}
                      checked={sort === mode}
                      onChange={() => chooseSort(mode)}
                    />
                    {tr(mode === "default" ? "panel.sortDefault" : "panel.sortRecent")}
                  </label>
                ))}
              </div>
              {manageUrl && (
                <>
                  <div className="more-menu-sep" />
                  <a href={manageUrl} target="_blank" rel="noopener noreferrer" onClick={() => setMenuOpen(false)}>
                    <SettingsIcon />
                    <span className="grow">{tr("panel.manage")}</span>
                    <span className="sr-only"> {tr("panel.newTab")}</span>
                    <ExternalIcon />
                  </a>
                </>
              )}
              {onFeedback && (
                <>
                  <div className="more-menu-sep" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onFeedback();
                    }}
                  >
                    <ChatIcon />
                    <span className="grow">{tr("panel.feedback")}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="prompt-toolbar">
        <label className="fp-search">
          <SearchIcon />
          <input
            type="search"
            placeholder={tr("panel.searchPlaceholder")}
            aria-label={tr("panel.search")}
            value={query}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
        </label>
        <button
          type="button"
          className={`fp-tool${favoritesOnly ? " is-on" : ""}`}
          aria-pressed={favoritesOnly}
          aria-label={tr("panel.favoritesOnly")}
          title={tr("panel.favoritesOnly")}
          onClick={() => setFavoritesOnly((v) => !v)}
        >
          <StarIcon />
        </button>
      </div>

      {pinned}
      {filtered.length === 0 ? (
        <p className="dt-note">
          {templates.length === 0
            ? tr("panel.noTemplates")
            : favoritesOnly && base.length === 0
              ? tr("panel.noFavorites")
              : tr("panel.noMatches")}
        </p>
      ) : (
        <div className={`prompt-list${compact ? " is-compact" : ""}`} data-testid="prompt-list">
          {list()}
        </div>
      )}
    </div>
  );
}
