import { t } from "../i18n/en";

// The pages' loaders (the entry's index.tsx): a startup error is shown as text instead of a
// spinner that spins forever — same pattern as the field panel (workitem/index.tsx).

/** The error's message, or a generic error. */

export const errorText = (e: unknown): string => (e instanceof Error && e.message ? e.message : t("error.generic"));

/** The error; with `onRetry`, a Try again button that reads everything again (for example settings that couldn't be
 * read: nothing runs until they can, rule 18). */
export function LoadError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  if (!onRetry) {
    return (
      <p className="chat-error" role="alert">
        {message}
      </p>
    );
  }
  return (
    <div className="chat-error" role="alert">
      <p>{message}</p>
      <button type="button" className="btn-link" onClick={onRetry}>
        {t("load.retry")}
      </button>
    </div>
  );
}
