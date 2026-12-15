import {
  type ChatMessage,
  type ChatProvider,
  type ProviderChunk,
  type StreamOptions,
  type ToolCall,
  ProviderError,
  type ProviderErrorKind,
} from "./chat-provider";

/** A redirect throws instead of being followed, so the key never goes on to another address. */
const fetchWithoutRedirect = (fetchFn: typeof fetch, url: string, init: RequestInit): Promise<Response> => fetchFn(url, { ...init, redirect: "error" });

export interface OpenRouterDeps {
  /** "" = no key header is sent (an OpenAI-compatible server without a key). */
  apiKey: string;
  baseUrl: string;
  fetchFn?: typeof fetch;
  /** "bearer" (default) = `Authorization: Bearer <key>`; "api-key" = `api-key: <key>` (Azure OpenAI). */
  auth?: "bearer" | "api-key";
  /** The provider kind; "anthropic" adds the header for direct browser access. Default "openrouter". */
  name?: string;
}

/** Rough character-based token approximation when the provider doesn't report usage. */
function approxTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/** Translates our internal ChatMessage format to the OpenAI-compatible wire format. */
function toWireMessage(m: ChatMessage): Record<string, unknown> {
  if (m.role === "assistant" && m.toolCalls?.length) {
    return {
      role: "assistant",
      content: m.content,
      tool_calls: m.toolCalls.map((tc) => ({
        id: tc.id,
        type: "function",
        function: { name: tc.name, arguments: tc.argumentsJson },
      })),
    };
  }
  if (m.role === "tool") {
    return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
  }
  return { role: m.role, content: m.content };
}

export class OpenRouterProvider implements ChatProvider {
  readonly name: string;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly deps: OpenRouterDeps) {
    this.fetchFn = deps.fetchFn ?? fetch;
    this.name = deps.name ?? "openrouter";
  }

  /** The key header for the provider's auth style. Anthropic answers a browser's CORS preflight only when the request
   * opts in with its direct browser access header (checked live 2026-12-14); it changes nothing for a server's call. */
  private authHeader(): Record<string, string> {
    // An OpenAI-compatible server may run without a key: then no key header at all, not an empty one.
    const key: Record<string, string> = !this.deps.apiKey
      ? {}
      : this.deps.auth === "api-key"
        ? { "api-key": this.deps.apiKey }
        : { Authorization: `Bearer ${this.deps.apiKey}` };
    return this.name === "anthropic" ? { ...key, "anthropic-dangerous-direct-browser-access": "true" } : key;
  }

  async *stream(messages: ChatMessage[], opts: StreamOptions): AsyncIterable<ProviderChunk> {
    if (opts.signal.aborted) throw new ProviderError("aborted before start");

    const combined = AbortSignal.any([opts.signal, AbortSignal.timeout(opts.timeoutMs)]);

    // The API key must never follow a redirect (defense in depth).
    const wireTools =
      opts.tools && opts.tools.length > 0
        ? opts.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }))
        : null;
    const post = async (withTools: boolean): Promise<Response> => {
      try {
        return await fetchWithoutRedirect(this.fetchFn, `${this.deps.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            ...this.authHeader(),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: opts.model,
            messages: messages.map(toWireMessage),
            stream: true,
            stream_options: { include_usage: true },
            ...(withTools && wireTools ? { tools: wireTools, tool_choice: opts.toolChoice ?? "auto" } : {}),
          }),
          signal: combined,
        });
      } catch {
        // The user aborted, the time limit ran out, or the service couldn't be reached at all.
        if (opts.signal.aborted) throw new ProviderError("aborted before response");
        if (combined.aborted) throw new ProviderError("timeout", undefined, undefined, "timeout");
        throw new ProviderError("network error", undefined, undefined, "network");
      }
    };
    let res = await post(true);
    // A provider that doesn't take tool_choice "none" (an OpenAI-compatible server): the old last round, without tools.
    if (res.status === 400 && wireTools && opts.toolChoice === "none") {
      void res.body?.cancel().catch(() => undefined);
      res = await post(false);
    }

    if (res.status === 429) {
      // An exhausted quota (OpenAI insufficient_quota, LiteLLM budget) must not look like a temporary overload.
      const ra = res.headers.get("retry-after");
      const kind = isQuotaBody(await readHead(res)) ? "quota" : undefined;
      throw new ProviderError("provider throttling", 429, ra ? Number(ra) : undefined, kind);
    }
    if (!res.ok || !res.body) {
      // 400/403/404: a short piece of the body decides whether it concerns the model, the context length or the quota.
      // Read only for the classification, never logged or shown. Otherwise the body is canceled right away.
      const readBody = res.status === 400 || res.status === 403 || res.status === 404;
      const kind = res.status === 402 ? "quota" : readBody ? classifyErrorBody(await readHead(res), res.status) : undefined;
      if (!readBody) void res.body?.cancel().catch(() => undefined);
      throw new ProviderError(`provider responded ${res.status}`, res.status, undefined, kind);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let producedText = "";
    let tokensIn: number | undefined;
    let tokensOut: number | undefined;
    let cachedIn: number | undefined;
    const toolCallAcc = new Map<number, { id?: string; name?: string; args: string }>();

    const abortError = (): ProviderError =>
      opts.signal.aborted
        ? new ProviderError("aborted during streaming")
        : new ProviderError("timeout", undefined, undefined, "timeout");
    const abortRace = new Promise<never>((_, reject) => {
      combined.addEventListener("abort", () => reject(abortError()), { once: true });
    });

    try {
      for (;;) {
        if (combined.aborted) throw abortError();
        let read: ReadableStreamReadResult<Uint8Array>;
        try {
          read = await Promise.race([reader.read(), abortRace]);
        } catch (e) {
          if (e instanceof ProviderError) throw e;
          // The abort (user or time limit) can reach the read before abortRace (undici).
          if (combined.aborted) throw abortError();
          // The service broke the stream: after text the answer is cut off, before text it couldn't be reached.
          throw new ProviderError("stream broken", undefined, undefined, producedText || toolCallAcc.size > 0 ? "interrupted" : "network");
        }
        const { done, value } = read;
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") continue;
          let json: unknown;
          try {
            json = JSON.parse(payload);
          } catch {
            continue;
          }
          const obj = json as {
            choices?: {
              delta?: {
                content?: string;
                tool_calls?: {
                  index: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }[];
              };
              finish_reason?: string | null;
            }[];
            usage?: {
              prompt_tokens?: number;
              completion_tokens?: number;
              prompt_tokens_details?: { cached_tokens?: number } | null;
              cache_read_input_tokens?: number;
            };
          };
          const choice = obj.choices?.[0];
          const delta = choice?.delta?.content;
          if (delta) {
            producedText += delta;
            yield { text: delta };
          }
          for (const tc of choice?.delta?.tool_calls ?? []) {
            const entry = toolCallAcc.get(tc.index) ?? { args: "" };
            if (tc.id) entry.id = tc.id;
            if (tc.function?.name) entry.name = tc.function.name;
            if (tc.function?.arguments) entry.args += tc.function.arguments;
            toolCallAcc.set(tc.index, entry);
          }
          if (obj.usage) {
            tokensIn = obj.usage.prompt_tokens;
            tokensOut = obj.usage.completion_tokens;
            const cached = obj.usage.prompt_tokens_details?.cached_tokens ?? obj.usage.cache_read_input_tokens;
            if (typeof cached === "number" && cached > 0) cachedIn = cached;
          }
        }
      }
    } finally {
      reader.releaseLock?.();
    }

    // Calls with a name are tool calls regardless of finish_reason: vLLM/LiteLLM can finish with
    // "stop" despite tool calls. A missing id is replaced, so the result can be linked to the call.
    const toolCalls: ToolCall[] = [...toolCallAcc.entries()]
      .filter(([, v]) => v.name)
      .sort(([a], [b]) => a - b)
      .map(([i, v]) => ({ id: v.id || `call_${crypto.randomUUID()}_${i}`, name: v.name ?? "", argumentsJson: v.args }));
    // Without usage from the provider: every round is approximated, the input with the tools' JSON (sent each round).
    const approxIn = () => approxTokens(messages.map((m) => m.content).join(" ") + (wireTools ? JSON.stringify(opts.tools) : ""));
    const usage = { ...(cachedIn !== undefined ? { cachedIn } : {}) };
    if (toolCalls.length > 0) {
      yield {
        toolCalls,
        tokensIn: tokensIn ?? approxIn(),
        tokensOut: tokensOut ?? approxTokens(toolCalls.map((t) => t.name + t.argumentsJson).join("")),
        ...usage,
      };
      return;
    }

    yield {
      done: true,
      tokensIn: tokensIn ?? approxIn(),
      tokensOut: tokensOut ?? approxTokens(producedText),
      ...usage,
    };
  }

  /** GET {base}/models with the key (the status check). The caller sets the time limit via signal. */
  async listModels(signal: AbortSignal): Promise<{ status: number; ids: string[] }> {
    const res = await fetchWithoutRedirect(this.fetchFn, `${this.deps.baseUrl}/models`, { headers: this.authHeader(), signal });
    if (!res.ok) {
      void res.body?.cancel().catch(() => undefined);
      return { status: res.status, ids: [] };
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return { status: res.status, ids: [] };
    }
    const data = (body as { data?: unknown } | null)?.data;
    const ids = (Array.isArray(data) ? data : [])
      .map((m) => (typeof m === "object" && m !== null ? (m as { id?: unknown }).id : undefined))
      .filter((id): id is string => typeof id === "string" && id !== "")
      .slice(0, MAX_MODEL_IDS);
    return { status: res.status, ids };
  }
}

/** At most this many model ids are read from the model list. */
const MAX_MODEL_IDS = 5000;

/** At most this many bytes of an error response are read (to classify the error). */
const ERROR_HEAD_BYTES = 2048;

/** The start of the error response body, at most ERROR_HEAD_BYTES; the rest is canceled. Error → "". */
async function readHead(res: Response): Promise<string> {
  const reader = typeof res.body?.getReader === "function" ? res.body.getReader() : undefined;
  if (!reader) {
    void res.body?.cancel?.().catch(() => undefined);
    return "";
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < ERROR_HEAD_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } catch {
    return "";
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  const head = new Uint8Array(Math.min(total, ERROR_HEAD_BYTES));
  let offset = 0;
  for (const chunk of chunks) {
    if (offset >= head.length) break;
    head.set(chunk.subarray(0, head.length - offset), offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(head);
}

/**
 * The body says the quota, credits or budget have run out: OpenRouter ("insufficient credits",
 * "requires more credits", "key limit exceeded"), LiteLLM ("Budget has been exceeded", ExceededBudget,
 * budget_exceeded) and OpenAI (insufficient_quota). Not ordinary rate limits ("rate limit").
 */
export function isQuotaBody(head: string): boolean {
  return /insufficient[ _]?(credits?|quota|balance)|requires more credits|credit balance is too low|budget has been exceeded|exceeded ?budget|budget_exceeded|exceeded your current quota|key limit exceeded/.test(
    head.toLowerCase(),
  );
}

/** 404 concerns the model (or the address); 400 and 403 are classified by the body's words. */
export function classifyErrorBody(head: string, status: number): ProviderErrorKind | undefined {
  if (isQuotaBody(head)) return "quota";
  if (status === 404) return "model";
  if (status === 403) return undefined;
  const text = head.toLowerCase();
  if (text.includes("context") && /length|token|maximum|too long/.test(text)) return "too-long";
  // Only errors that explicitly concern the model name: LiteLLM writes "Received Model Group=…" in every error response.
  if (/invalid model|unknown model|no such model|model_not_found|model[^.\n]{0,40}(not found|does not exist)/.test(text)) return "model";
  return undefined;
}

/**
 * Base URL and key for the AI platform. Shared by the chat and the reranking so they
 * can never point in different directions. `AI_API_KEY` with `OPENROUTER_API_KEY` as fallback;
 * `openai-compatible` requires `AI_BASE_URL` (otherwise the key would go to OpenRouter).
 */
export function resolveAiEndpoint(env: Record<string, string | undefined>): { apiKey: string; baseUrl: string } {
  const provider = env.AI_PROVIDER || "openrouter";
  if (provider !== "openrouter" && provider !== "openai-compatible") {
    throw new Error(`unknown AI_PROVIDER: ${provider}`);
  }
  const apiKey = env.AI_API_KEY || env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("AI_API_KEY is missing (or the fallback OPENROUTER_API_KEY)");
  const baseUrl = env.AI_BASE_URL || (provider === "openrouter" ? "https://openrouter.ai/api/v1" : undefined);
  if (!baseUrl) throw new Error("AI_BASE_URL is required for AI_PROVIDER=openai-compatible");
  return { apiKey, baseUrl };
}

/**
 * Picks the AI client from env. `openrouter` (default) and `openai-compatible` (e.g.
 * LiteLLM) are the same OpenAI-compatible client. See `resolveAiEndpoint`.
 */
export function selectProvider(env: Record<string, string | undefined>): ChatProvider {
  return new OpenRouterProvider(resolveAiEndpoint(env));
}
