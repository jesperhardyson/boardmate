/**
 * A settings section that is loading: shimmering rows (run mode's .run-skeleton, still with reduced motion) in place of
 * a line of text, so the section keeps roughly its shape. The label is what screen readers hear.
 */
export function SectionSkeleton({ label }: { label: string }) {
  return (
    <div className="run-skeleton" role="status">
      <span aria-hidden="true" />
      <span aria-hidden="true" />
      <span aria-hidden="true" />
      <span aria-hidden="true" />
      <div className="sr-only">{label}</div>
    </div>
  );
}
