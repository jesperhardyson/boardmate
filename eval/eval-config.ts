// The eval scripts' settings from the environment: the AI service itself comes from selectProvider(process.env).

export interface EvalConfig {
  /** DEFAULT_MODEL: the model when --models isn't given. */
  defaultModel: string;
  /** AI_TIMEOUT_MS: per model call. */
  timeoutMs: number;
  /** CHAT_HISTORY_MAX_TURNS / CHAT_HISTORY_MAX_CHARS: the history window, as in the chat. */
  chatHistoryMaxTurns?: number;
  chatHistoryMaxChars?: number;
}

const positiveInt = (v: string | undefined): number | undefined => {
  if (!v || !/^\d+$/.test(v)) return undefined;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
};

export function loadEvalConfig(env: Record<string, string | undefined>): EvalConfig {
  return {
    defaultModel: env.DEFAULT_MODEL ?? "openai/gpt-4o-mini",
    timeoutMs: positiveInt(env.AI_TIMEOUT_MS) ?? 60000,
    chatHistoryMaxTurns: positiveInt(env.CHAT_HISTORY_MAX_TURNS),
    chatHistoryMaxChars: positiveInt(env.CHAT_HISTORY_MAX_CHARS),
  };
}
