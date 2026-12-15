import type { ReactNode } from "react";

function icon(path: ReactNode, fill = false): ReactNode {
  return (
    <svg
      className="ic"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill={fill ? "currentColor" : "none"}
      stroke={fill ? "none" : "currentColor"}
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {path}
    </svg>
  );
}

export function ChatIcon() {
  return icon(
    <path d="M2.5 3.2h11a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H6.3l-2.8 2.6v-2.6H2.5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z" />,
  );
}

export function ContextIcon() {
  return icon(
    <>
      <path d="M4.3 2h5l2.4 2.4v9.3h-7.4z" />
      <path d="M9.3 2v2.4h2.4" />
      <path d="M5.8 8.6h4.1M5.8 10.6h4.1" />
    </>,
  );
}

export function HelpIcon() {
  return icon(
    <>
      <circle cx="8" cy="8" r="6.5" />
      <path d="M6.2 6.2a1.9 1.9 0 1 1 2.9 1.6c-.7.4-1.1.9-1.1 1.7" />
      <path d="M8 11.9v.01" />
    </>,
  );
}

export function NewChatIcon() {
  return icon(<path d="M8 3v10M3 8h10" />);
}

export function StatsIcon() {
  return icon(
    <>
      <rect x="2.3" y="8.2" width="2.4" height="5.3" />
      <rect x="6.8" y="5" width="2.4" height="8.5" />
      <rect x="11.3" y="2.3" width="2.4" height="11.2" />
    </>,
    true,
  );
}

export function SettingsIcon() {
  return icon(
    <>
      <line x1="2" y1="4" x2="14" y2="4" />
      <circle cx="10" cy="4" r="1.4" />
      <line x1="2" y1="8" x2="14" y2="8" />
      <circle cx="6" cy="8" r="1.4" />
      <line x1="2" y1="12" x2="14" y2="12" />
      <circle cx="11" cy="12" r="1.4" />
    </>,
  );
}

export function PlayIcon() {
  return icon(<path d="M4 2.8v10.4a.6.6 0 0 0 .92.5l8.3-5.2a.6.6 0 0 0 0-1l-8.3-5.2a.6.6 0 0 0-.92.5z" />, true);
}

export function PromptsIcon() {
  return icon(
    <>
      <rect x="2.3" y="2.3" width="9" height="6.6" rx="1" />
      <path d="M4.7 11.4h9v-6.6" />
    </>,
  );
}

/** "Save as test question" (bookmark) and saved (check mark). */
export function SaveIcon() {
  return icon(<path d="M4.5 2.5h7v11L8 11l-3.5 2.5z" />);
}

export function CheckIcon() {
  return icon(<path d="M3.5 8.5l3 3 6-7" />);
}

export function CopyIcon() {
  return icon(
    <>
      <rect x="5" y="5" width="8" height="9" rx="1.5" />
      <path d="M3 10.5V3.5A1.5 1.5 0 0 1 4.5 2H10" />
    </>,
  );
}

// --- The field panel: toolbar, menu and icon per field ---

export function SearchIcon() {
  return icon(
    <>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M13.5 13.5l-3.3-3.3" />
    </>,
  );
}

export function StarIcon() {
  return icon(<path d="M8 1.9l1.8 3.8 4.1.6-3 2.9.7 4.1L8 11.4l-3.6 1.9.7-4.1-3-2.9 4.1-.6z" />);
}

export function DotsIcon() {
  return icon(
    <>
      <circle cx="3.3" cy="8" r="1.3" />
      <circle cx="8" cy="8" r="1.3" />
      <circle cx="12.7" cy="8" r="1.3" />
    </>,
    true,
  );
}

export function CardsIcon() {
  return icon(
    <>
      <rect x="2.5" y="2.5" width="11" height="4.6" rx="1.2" />
      <rect x="2.5" y="8.9" width="11" height="4.6" rx="1.2" />
    </>,
  );
}

export function ListIcon() {
  return icon(<path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01" />);
}

export function ExternalIcon() {
  return icon(<path d="M9.5 2.5h4v4M13.5 2.5L7.5 8.5M12 9.5v3.3a.7.7 0 0 1-.7.7H3.2a.7.7 0 0 1-.7-.7V4.7a.7.7 0 0 1 .7-.7h3.3" />);
}

export function CheckboxIcon() {
  return icon(
    <>
      <path d="M6 7.5l2 2 5.5-5.5" />
      <path d="M13.5 8.5v4.3a.7.7 0 0 1-.7.7H3.2a.7.7 0 0 1-.7-.7V3.2a.7.7 0 0 1 .7-.7h6.3" />
    </>,
  );
}

export function TitleIcon() {
  return icon(<path d="M3 4.5V3h10v1.5M6 13h4M8 3v10" />);
}

export function BugIcon() {
  return icon(
    <>
      <rect x="5.5" y="4.5" width="5" height="9" rx="2.5" />
      <path d="M8 4.5V2.5M2.5 9h3M10.5 9h3M3.3 5.3l2.2 1.4M12.7 5.3l-2.2 1.4M3.3 12.7l2.2-1.4M12.7 12.7l-2.2-1.4" />
    </>,
  );
}

export function FieldIcon() {
  return icon(
    <>
      <rect x="2" y="4" width="12" height="8" rx="1.5" />
      <path d="M5 6.5v3" />
    </>,
  );
}

/** Insights magic wand (brand red via `.ic-wand`); `size` in px. */

export function WandIcon({ size = 14 }: { size?: number }) {
  return (
    <svg className="ic ic-wand" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
      <path d="M4 20L15 9" />
      <path d="M15 9l2-2 2 2-2 2z" />
      <path d="M9 4v3M7.5 5.5h3M19 13v3M17.5 14.5h3M20 4v2M19 5h2" />
    </svg>
  );
}

export function ReloadIcon() {
  return icon(
    <>
      <path d="M13.3 8a5.3 5.3 0 1 1-1.56-3.77" />
      <path d="M13.3 2.7v3.3H10" />
    </>,
  );
}

export function SendIcon() {
  return icon(<path d="M2.7 8l10.6-5.3-4 10.6-1.3-4.6z" />);
}

/** The chat composer's send button: an arrow up. */
export function ArrowUpIcon() {
  return icon(<path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" />);
}

/** The chat composer's stop button while an answer streams: a filled square. */
export function StopIcon() {
  return icon(<rect x="4" y="4" width="8" height="8" rx="1.5" />, true);
}
