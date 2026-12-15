import type { ReactNode } from "react";

/**
 * An info box: neutral blue-grey with an info icon. Real warnings keep the warning style (.dt-warning).
 * The content may be several paragraphs; `action` sits at the right (e.g. a link button that expands help).
 */
export function InfoNote({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="ps-info">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </svg>
      <div className="ps-info-text">{children}</div>
      {action}
    </div>
  );
}
