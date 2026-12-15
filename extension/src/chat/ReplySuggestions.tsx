import { cleanReplySuggestions } from "@boardmate/shared/src/reply-suggestions";
import { t } from "../i18n/en-chat-lazy";

/**
 * The reply suggestions under the latest answer (reply-suggestions chunk), lazy part. The suggestions are cleaned here
 * (unchecked from the stream or storage) and shown as plain text; a click sends the suggestion as a
 * regular question.
 */
export function ReplySuggestions({ raw, onAsk }: { raw: unknown; onAsk: (text: string) => void }) {
  const items = cleanReplySuggestions(raw);
  if (items.length === 0) return null;
  return (
    <div className="starter-chips follow-ups" role="group" aria-label={t("chat.replySuggestions")}>
      {items.map((text) => (
        <button key={text} type="button" className="starter-chip" onClick={() => onAsk(text)}>
          {text}
        </button>
      ))}
    </div>
  );
}
