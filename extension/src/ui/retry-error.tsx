import { loadRetry } from "../i18n/en-load";

// A startup error with Try again, which reads everything again: for example settings that couldn't be read, where
// nothing runs until they can (rule 18). Its own module, so the entries without a retry don't carry it.

export function RetryError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="chat-error" role="alert">
      <p>{message}</p>
      <button type="button" className="btn-link" onClick={onRetry}>
        {loadRetry()}
      </button>
    </div>
  );
}
