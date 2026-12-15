import type { ReactNode } from "react";

// A collapsible panel on the settings pages (project and organization): the header is a button with
// aria-expanded/aria-controls, icon, title, summary, status badge and chevron. The content is mounted by
// the page (lazy code) and stays hidden when the panel collapses.

/** The status pill's tone, the same on both settings pages: ok (Connected / On), neutral (Off and counts), attention. */
export type PillTone = "ok" | "neutral" | "attention";

export function StatusPill({ tone, text }: { tone: PillTone; text: string }) {
  return <span className={`ps-pill is-${tone}`}>{text}</span>;
}

export interface PanelCardProps {
  id: string;
  /** The icon's SVG content (path etc.), drawn at 24×24. */
  icon: ReactNode;
  title: string;
  summary: string;
  pill: string;
  tone: PillTone;
  open: boolean;
  disabled?: boolean;
  /** The content renders only once the panel has been expanded. */
  mounted: boolean;
  onToggle: () => void;
  sectionRef?: (el: HTMLElement | null) => void;
  children?: ReactNode;
}

export function PanelCard({ id, icon, title, summary, pill, tone, open, disabled, mounted, onToggle, sectionRef, children }: PanelCardProps) {
  const bodyId = `ps-body-${id}`;
  const headId = `ps-head-${id}`;
  return (
    <section className={`ps-card ps-panel${open ? " is-open" : ""}`} ref={sectionRef}>
      <h2 className="ps-panel-heading">
        <button type="button" id={headId} className="ps-panel-head" aria-expanded={open} aria-controls={bodyId} disabled={disabled} onClick={onToggle}>
          <span className="ps-panel-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
              {icon}
            </svg>
          </span>
          <span className="ps-panel-titles">
            <span className="ps-panel-title">{title}</span>
            <span className="ps-panel-summary">{summary}</span>
          </span>
          <StatusPill tone={tone} text={pill} />
          <svg className="ps-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </h2>
      <div id={bodyId} role="region" aria-labelledby={headId} className="ps-panel-body" hidden={!open}>
        {mounted && children}
      </div>
    </section>
  );
}
