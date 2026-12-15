/** Boardmate's mark: two stacked cards on the brand teal (decorative; the name is next to it). */
export function BoardmateMark() {
  return (
    <span className="bm-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6">
        <rect x="5" y="4" width="14" height="7" rx="2" />
        <rect x="5" y="13" width="14" height="7" rx="2" />
      </svg>
    </span>
  );
}
