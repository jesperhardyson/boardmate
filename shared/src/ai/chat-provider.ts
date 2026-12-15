export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  argumentsJson: string;
}

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** Only on role "tool": which tool call id the result belongs to. */
  toolCallId?: string;
  /** Only on role "assistant": tool calls the model requested this turn. */
  toolCalls?: ToolCall[];
  /**
   * Only on role "assistant": the provider's own record of that answer (ProviderChunk.replay), sent back unchanged in
   * the same turn's next round. Opaque to everything but the provider that made it (Anthropic: the content blocks with
   * their thinking signatures, which must be replayed verbatim). Never stored or logged.
   */
  replay?: ProviderReplay;
};

/** A provider's record of one answer; `provider` names the adapter that may read `data`. */
export interface ProviderReplay {
  provider: string;
  /** The model that answered: a replay (e.g. Anthropic's thinking signatures) only goes back to that model. */
  model?: string;
  data: unknown;
}

export type ProviderChunk = {
  text?: string;
  done?: boolean;
  tokensIn?: number;
  tokensOut?: number;
  /** Input tokens the provider served from its prompt cache (part of tokensIn), when it reports them. */
  cachedIn?: number;
  /** Set instead of done when the model wants to call tools (the turn isn't finished). */
  toolCalls?: ToolCall[];
  /** With toolCalls: what the caller passes back as the assistant message's `replay` in the next round. */
  replay?: ProviderReplay;
};

export interface StreamOptions {
  model: string;
  signal: AbortSignal;
  timeoutMs: number;
  tools?: ToolDefinition[];
  /**
   * "none": the tools are sent but may not be called (the chat's forced last round). The request stays the same as
   * the rounds before it, so the provider's prompt cache still matches. Default "auto".
   */
  toolChoice?: "auto" | "none";
}

export interface ChatProvider {
  readonly name: string;
  stream(messages: ChatMessage[], opts: StreamOptions): AsyncIterable<ProviderChunk>;
  /** The model list (GET /models) with the provider's key, for the status check. Throws on network errors. */
  listModels?(signal: AbortSignal): Promise<{ status: number; ids: string[] }>;
}

/** What happened when the provider gave no answer, beyond the HTTP status (error-message.ts classifies). */
/** `quota`: the quota, credits or budget have run out (402, or 400/403/429 whose body says so). */
export type ProviderErrorKind = "network" | "timeout" | "model" | "too-long" | "interrupted" | "quota";

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryAfter?: number,
    readonly kind?: ProviderErrorKind,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
