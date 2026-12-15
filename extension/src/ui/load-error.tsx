import { t } from "../i18n/en";

// The pages' loaders (the entry's index.tsx): a startup error is shown as text instead of a
// spinner that spins forever — same pattern as the field panel (workitem/index.tsx).

/** The error's message, or a generic error. */

export const errorText = (e: unknown): string => (e instanceof Error && e.message ? e.message : t("error.generic"));

export function LoadError({ message }: { message: string }) {
  return (
    <p className="chat-error" role="alert">
      {message}
    </p>
  );
}
