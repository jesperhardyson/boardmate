import type { ChatMessage, ChatProvider } from "./chat-provider";

export interface Answer {
  raw: string;
  tokensIn: number;
  tokensOut: number;
  cachedIn: number;
  /** The provider's error (thrown by the stream). */
  error?: unknown;
}

/** The whole answer as text, with the token counts; a provider error is returned, not thrown. */
export async function collectAnswer(
  provider: ChatProvider,
  messages: ChatMessage[],
  opts: { model: string; signal: AbortSignal; timeoutMs: number },
): Promise<Answer> {
  const a: Answer = { raw: "", tokensIn: 0, tokensOut: 0, cachedIn: 0 };
  try {
    for await (const c of provider.stream(messages, opts)) {
      if (opts.signal.aborted) break;
      if (c.text) a.raw += c.text;
      if (c.done) {
        a.tokensIn += c.tokensIn ?? 0;
        a.tokensOut += c.tokensOut ?? 0;
        a.cachedIn += c.cachedIn ?? 0;
      }
    }
  } catch (e) {
    a.error = e;
  }
  return a;
}
