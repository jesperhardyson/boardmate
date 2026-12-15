import { useEffect, useState } from "preact/hooks";
import { fill, t } from "../i18n/en-chat-lazy";
import "./ai-health.css";

// The reply suggestions ship with this chunk: no chunk of their own.
export { ReplySuggestions } from "./ReplySuggestions";

// Lazy part of the chat: the error row with the right action, the test questions button and the reply suggestions.

/** The error chunk (SseChunk) with what the error row uses. */
export interface ChatError {
  message?: string;
  code?: string;
  retryAfter?: number;
}

/** Errors where a retry doesn't help: the administrator needs to change something. */
const NO_RETRY = new Set(["ai-configuration", "ai-not-configured", "ai-model", "ai-quota"]);

export interface ChatErrorNoticeProps {
  error: ChatError;
  /** Sends the same question again; missing while an answer is in progress. */
  onRetry?: () => void;
  onNewConversation: () => void;
}

/** The error and the action: Try again (with a countdown on overload), New conversation or none. */
export function ChatErrorNotice({ error, onRetry, onNewConversation }: ChatErrorNoticeProps) {
  const [wait, setWait] = useState(error.retryAfter && error.retryAfter > 0 ? Math.ceil(error.retryAfter) : 0);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  let action = null;
  if (error.code === "ai-too-long") {
    action = (
      <button type="button" className="btn-ghost" onClick={onNewConversation}>
        {t("chat.errorNewConversation")}
      </button>
    );
  } else if (onRetry && !NO_RETRY.has(error.code ?? "")) {
    action = (
      <button type="button" className="btn-ghost" onClick={onRetry} disabled={wait > 0}>
        {wait > 0 ? fill(t("chat.errorRetryIn"), { n: wait }) : t("chat.errorRetry")}
      </button>
    );
  }
  return (
    <div className="chat-error-row">
      <p className="chat-error" data-testid="chat-error" role="alert">
        {error.message}
      </p>
      {action}
    </div>
  );
}

export interface QuestionsButtonProps {
  store: { countQuestions?: (projectId: string) => number; openQuestions?: (projectId: string, onClose: () => void) => unknown };
  projectId: string;
  /** Changes when a test question is saved: the count is read again. */
  tick: number;
}

/** "Test questions (n)" in the chat's toolbar (lazy): opens the export dialog; only shown when there are saved questions. */
export function QuestionsButton({ store, projectId, tick }: QuestionsButtonProps) {
  const count = () => store.countQuestions?.(projectId) ?? 0;
  const [n, setN] = useState(count);
  useEffect(() => setN(count()), [tick, projectId]);
  if (n <= 0) return null;
  return (
    <button type="button" className="btn-ghost btn-small" onClick={() => store.openQuestions?.(projectId, () => setN(count()))}>
      {fill(t("chat.testQuestions"), { n })}
    </button>
  );
}
