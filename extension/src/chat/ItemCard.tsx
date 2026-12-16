import { useState } from "preact/hooks";
import type { ReactNode } from "react";
import { checkWorkItemCard, type WorkItemCard, type WorkItemTypeAppearance } from "@boardmate/shared";
import { fill, t } from "../i18n/en-item";
import { safeColor, safeIcon } from "./WorkItemChip";
import "./item-card.css";

/** menu/menu-logic.ts's TEST_CASE_TYPE, repeated: importing it made a chunk of its own in the sidebar (its budget). */
const TEST_CASE = "Test Case";

type RenderPath = (kind: "iteration" | "area", path: string) => ReactNode;

export interface ItemCardProps {
  card: WorkItemCard;
  appearance?: WorkItemTypeAppearance;
  /** Only the header row until the user expands (several cards in the same answer). */
  collapsed?: boolean;
  workItemUrl?: (id: number) => string;
  renderRef: (id: number, key: string) => ReactNode;
  renderPath: RenderPath;
  /** Sends a regular question in the chat (the quick buttons). Never writes anything directly. */
  onAsk?: (text: string) => void;
  askDisabled?: boolean;
  /** A test case: "Test steps" opens the test steps dialog (instead of asking to break it down). */
  onTestSteps?: (id: number) => void;
  now?: () => number;
}

const DAY = 86_400_000;
/** Texts (description, AC, repro steps) longer than this (or with more lines) are shown collapsed. */
const CLAMP_CHARS = 160;
const CLAMP_LINES = 3;

/** The changed date relative to today: "today", "yesterday", "N days ago", otherwise the date (user locale). */
export function relativeDay(iso: string, nowMs: number): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const startOf = (ms: number) => new Date(new Date(ms).toDateString()).getTime();
  const days = Math.round((startOf(nowMs) - startOf(at)) / DAY);
  if (days <= 0) return t("item.today");
  if (days === 1) return t("item.yesterday");
  if (days < 30) return fill(t("item.daysAgo"), { n: days });
  return new Date(at).toLocaleDateString();
}

/** One of the card's text sections with a heading, collapsed with its own Show more/Show less when long. */
function TextSection({ label, text, truncated }: { label: string; text: string; truncated?: boolean }) {
  const [more, setMore] = useState(false);
  const shown = `${text}${truncated ? "…" : ""}`;
  const clampable = shown.length > CLAMP_CHARS || shown.split("\n").length > CLAMP_LINES || !!truncated;
  return (
    <div className="item-text">
      <div className="item-text-label">{label[0].toUpperCase() + label.slice(1)}</div>
      <p className={`item-desc${clampable && !more ? " is-clamped" : ""}`}>{shown}</p>
      {clampable && (
        <button type="button" className="btn-ghost item-more" onClick={() => setMore(!more)}>
          {more ? t("item.less") : t("item.more")}
        </button>
      )}
    </div>
  );
}

/**
 * The work item card in the chat. Built from
 * the tool's data; everything is shown as text or known links, never as HTML.
 */
export function ItemCard(props: ItemCardProps) {
  const { card, appearance, workItemUrl, renderRef, renderPath, onAsk, askDisabled } = props;
  const [open, setOpen] = useState(!props.collapsed);
  const href = workItemUrl?.(card.id);
  const icon = safeIcon(appearance?.iconDataUri);
  // Validated like the chip's (it ends up in `style`); only the state's own entry, never a prototype property.
  const states = appearance?.states;
  const stateColor = states && Object.hasOwn(states, card.state) ? safeColor(states[card.state]) : null;
  const nowMs = (props.now ?? Date.now)();

  const changed = card.changedDate ? relativeDay(card.changedDate, nowMs) : "";

  const grid: [string, ReactNode][] = [];
  // The project root isn't a sprint: it's only shown in the Missing row, not as "Sprint: <project>".
  if (card.iterationPath && !card.missing.includes("sprint")) {
    grid.push([t("item.sprint"), renderPath("iteration", card.iterationPath)]);
  }
  if (card.areaPath) grid.push([t("item.area"), renderPath("area", card.areaPath)]);
  if (card.assignedTo) grid.push([t("item.assigned"), card.assignedTo]);
  if (card.priority !== undefined) grid.push([t("item.priority"), String(card.priority)]);
  if (card.parentId !== undefined) grid.push([t("item.parent"), renderRef(card.parentId, "parent")]);
  if (changed) grid.push([t("item.changed"), changed]);

  return (
    <section className="item-card" aria-label={`#${card.id} ${card.title}`}>
      <header className="item-head">
        {icon && <img src={icon} alt="" width={16} height={16} />}
        {href ? (
          <a className="item-id" href={href} target="_blank" rel="noopener noreferrer">
            #{card.id}
          </a>
        ) : (
          <span className="item-id">#{card.id}</span>
        )}
        <span className="item-state">
          {stateColor && <span className="item-state-dot" style={{ background: stateColor }} aria-hidden="true" />}
          {card.state}
        </span>
        <span className="item-title">{card.title}</span>
        {props.collapsed && (
          <button type="button" className="btn-ghost item-toggle" aria-expanded={open} aria-label={t("item.expand")} onClick={() => setOpen(!open)}>
            {open ? "▾" : "▸"}
          </button>
        )}
        {href && (
          <a className="item-open" href={href} target="_blank" rel="noopener noreferrer">
            {fill(t("item.open"), { type: card.type })}
            <span className="sr-only"> {t("item.newTab")}</span>
            {/* External link icon (like ExternalIcon in ui/icons), inline so it ships with the lazy chunk. */}
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
              <path d="M9.5 2.5h4v4M13.5 2.5l-6 6M12 9.5V13.5H2.5V4H6" />
            </svg>
          </a>
        )}
      </header>
      {open && (
        <>
          {grid.length > 0 && (
            <dl className="item-grid">
              {grid.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {card.tags.length > 0 && (
            <p className="item-tags">
              {card.tags.map((tag) => (
                <span key={tag} className="item-tag">
                  {tag}
                </span>
              ))}
            </p>
          )}
          {card.description && <TextSection label={t("item.missing.description")} text={card.description} truncated={card.descriptionTruncated} />}
          {card.acceptanceCriteria && (
            <TextSection label={t("item.missing.acceptance")} text={card.acceptanceCriteria} truncated={card.acceptanceCriteriaTruncated} />
          )}
          {card.reproSteps && <TextSection label={t("item.missing.repro")} text={card.reproSteps} truncated={card.reproStepsTruncated} />}
          {card.missing.length > 0 && (
            <p className="item-missing">
              {fill(t("item.missing"), { list: card.missing.map((m) => t(`item.missing.${m}`)).join(", ") })}
            </p>
          )}
          {onAsk && (
            <div className="btn-row item-actions">
              {card.missing.includes("acceptance") && (
                <button type="button" className="btn-ghost" disabled={askDisabled} onClick={() => onAsk(fill(t("item.askAcText"), { id: card.id }))}>
                  {t("item.askAc")}
                </button>
              )}
              {card.type === TEST_CASE && props.onTestSteps ? (
                <button type="button" className="btn-ghost" onClick={() => props.onTestSteps!(card.id)}>
                  {t("item.testSteps")}
                </button>
              ) : (
                <button type="button" className="btn-ghost" disabled={askDisabled} onClick={() => onAsk(fill(t("item.askBreakdownText"), { id: card.id }))}>
                  {t("item.askBreakdown")}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** The card with the check in the lazy chunk: an invalid card gives the fallback (the chip). */
export function CheckedItemCard({
  raw,
  fallback,
  appearanceFor,
  ...rest
}: Omit<ItemCardProps, "card" | "appearance"> & {
  raw: unknown;
  fallback: ReactNode;
  appearanceFor?: (type: string) => WorkItemTypeAppearance | undefined;
}) {
  const [card] = useState(() => checkWorkItemCard(raw));
  return card ? <ItemCard {...rest} card={card} appearance={appearanceFor?.(card.type)} /> : <>{fallback}</>;
}
