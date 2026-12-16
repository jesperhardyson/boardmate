import type { CSSProperties } from "react";
import type { WorkItemRef, WorkItemTypeAppearance } from "@boardmate/shared";

export type ChipKind = "bug" | "story" | "task" | "feature" | "epic" | "neutral";

/** Small fixed table: work item type → color type. Everything else is neutral. */
const KIND_BY_TYPE: Record<string, ChipKind> = {
  Bug: "bug",
  "User Story": "story",
  "Product Backlog Item": "story",
  Task: "task",
  Feature: "feature",
  Epic: "epic",
};

export function chipKindForType(type: string): ChipKind {
  return Object.hasOwn(KIND_BY_TYPE, type) ? KIND_BY_TYPE[type]! : "neutral";
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
// Only embedded SVG in base64 — never an external URL or another image type.
const SVG_DATA_URI_RE = /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+={0,2}$/;

/** ADO color from the engine, validated again before it ends up in `style`. */
export function safeColor(x: string | null | undefined): string | null {
  return typeof x === "string" && HEX_COLOR_RE.test(x) ? x : null;
}

/** Type icon from the engine, validated again before it ends up in `src`. */
export function safeIcon(x: string | null | undefined): string | null {
  return typeof x === "string" && SVG_DATA_URI_RE.test(x) ? x : null;
}

export interface WorkItemChipProps {
  item: WorkItemRef;
  /** The project's appearance for the type (ADO icon, type and state color). Decoration only:
   * the text colors are the verified ones from styles.css. */
  appearance?: WorkItemTypeAppearance;
  /** If set, the chip becomes a link that opens in a new tab, otherwise a span. */
  href?: string;
}

/** Compact inline chip: #id + title (CSS-truncated). The title is always text,
 * never HTML. Type and state are in the title attribute and as small text. */
export function WorkItemChip({ item, href, appearance }: WorkItemChipProps) {
  const tooltip = `#${item.id} ${item.title} — ${item.type}, ${item.state}`;
  // Accessible name with separators: "#7 Title, Bug, New".
  const label = `#${item.id} ${item.title}, ${item.type}, ${item.state}`;
  const icon = safeIcon(appearance?.iconDataUri);
  const typeColor = icon ? null : safeColor(appearance?.color);
  // states comes from the network — can be missing or null despite the type.
  const states = appearance?.states ?? {};
  const stateColor = Object.hasOwn(states, item.state) ? safeColor(states[item.state]) : null;
  const className = `wi-chip wi-chip-${chipKindForType(item.type)}${icon ? " wi-chip-icon" : ""}`;
  // Icon → no type-colored border. Otherwise ADO's type color if valid, otherwise the table.
  const style = typeColor ? ({ "--wi-kind": typeColor } as CSSProperties) : undefined;
  const content = (
    <>
      {icon && <img className="wi-chip-type-icon" src={icon} alt="" width={14} height={14} />}
      <span className="wi-chip-id">#{item.id}</span>
      <span className="wi-chip-title">{item.title}</span>
      {stateColor && <span className="wi-chip-dot" aria-hidden="true" style={{ "--wi-state": stateColor } as CSSProperties} />}
      <span className="wi-chip-meta">{item.state}</span>
    </>
  );
  return href ? (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer" title={tooltip} aria-label={label} style={style}>
      {content}
    </a>
  ) : (
    <span className={className} title={tooltip} style={style}>
      {content}
    </span>
  );
}
