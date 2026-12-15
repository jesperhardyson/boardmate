import { afterEach, describe, expect, test, vi } from "vitest";
import { OpenRouterProvider, STREAM_TOTAL_LIMIT_MS } from "./openai-compatible";
import { type ChatMessage, type ProviderChunk, ProviderError } from "./chat-provider";

const enc = new TextEncoder();

/** A fetch whose answer streams the given pieces (strings or raw bytes), then closes. */
function streamingFetch(pieces: (string | Uint8Array)[]): { fetchFn: typeof fetch; canceled: () => boolean } {
  let canceled = false;
  const fetchFn = (async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const p of pieces) c.enqueue(typeof p === "string" ? enc.encode(p) : p);
          c.close();
        },
        cancel() {
          canceled = true;
        },
      }),
      { status: 200 },
    )) as unknown as typeof fetch;
  return { fetchFn, canceled: () => canceled };
}

const data = (o: unknown): string => `data: ${JSON.stringify(o)}\n\n`;
const text = (t: string): string => data({ choices: [{ delta: { content: t } }] });

async function collect(fetchFn: typeof fetch, opts: { signal?: AbortSignal; timeoutMs?: number; messages?: ChatMessage[] } = {}) {
  const p = new OpenRouterProvider({ apiKey: "k", baseUrl: "https://ai.example.com/v1", fetchFn });
  const chunks: ProviderChunk[] = [];
  for await (const c of p.stream(opts.messages ?? [{ role: "user", content: "hi" }], {
    model: "m",
    signal: opts.signal ?? new AbortController().signal,
    timeoutMs: opts.timeoutMs ?? 5000,
  })) {
    chunks.push(c);
  }
  return chunks;
}

async function collectError(fetchFn: typeof fetch, opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<ProviderError> {
  try {
    await collect(fetchFn, opts);
  } catch (e) {
    expect(e).toBeInstanceOf(ProviderError);
    return e as ProviderError;
  }
  throw new Error("expected the stream to throw");
}

const textOf = (chunks: ProviderChunk[]) => chunks.map((c) => c.text ?? "").join("");

afterEach(() => {
  vi.useRealTimers();
});

describe("OpenRouterProvider.stream: SSE parsing", () => {
  test("joins text split across chunks, also mid-line, and ends with done", async () => {
    const all = text("Hel") + text("lo");
    const { fetchFn } = streamingFetch([all.slice(0, 7), all.slice(7, 30), all.slice(30), "data: [DONE]\n\n"]);
    const chunks = await collect(fetchFn);
    expect(textOf(chunks)).toBe("Hello");
    expect(chunks.at(-1)?.done).toBe(true);
  });

  test("a multibyte character split across chunks is decoded whole", async () => {
    const bytes = enc.encode(text("café 10 €"));
    const cut = bytes.indexOf(0xe2) + 1; // inside the three-byte "€"
    const { fetchFn } = streamingFetch([bytes.slice(0, cut), bytes.slice(cut)]);
    expect(textOf(await collect(fetchFn))).toBe("café 10 €");
  });

  test("CRLF line endings are accepted", async () => {
    const { fetchFn } = streamingFetch([`data: ${JSON.stringify({ choices: [{ delta: { content: "A" } }] })}\r\n\r\n`, "data: [DONE]\r\n\r\n"]);
    const chunks = await collect(fetchFn);
    expect(textOf(chunks)).toBe("A");
    expect(chunks.at(-1)?.done).toBe(true);
  });

  test("a last line without a trailing newline is still read", async () => {
    const { fetchFn } = streamingFetch([text("A"), `data: ${JSON.stringify({ choices: [{ delta: { content: "B" } }] })}`]);
    expect(textOf(await collect(fetchFn))).toBe("AB");
  });

  test("reports the provider's usage", async () => {
    const { fetchFn } = streamingFetch([text("A"), data({ choices: [], usage: { prompt_tokens: 11, completion_tokens: 3 } }), "data: [DONE]\n\n"]);
    const chunks = await collect(fetchFn);
    expect(chunks.at(-1)).toMatchObject({ done: true, tokensIn: 11, tokensOut: 3 });
  });
});

describe("OpenRouterProvider.stream: errors inside the stream", () => {
  test("an error event after text throws interrupted instead of ending as a normal answer", async () => {
    const { fetchFn } = streamingFetch([
      text("Hel"),
      data({ error: { code: 502, message: "upstream" }, choices: [{ delta: { content: "" }, finish_reason: "error" }] }),
      "data: [DONE]\n\n",
    ]);
    const e = await collectError(fetchFn);
    expect(e.kind).toBe("interrupted");
  });

  test("an error event before anything arrived throws network", async () => {
    const { fetchFn } = streamingFetch([data({ error: { message: "upstream" } }), "data: [DONE]\n\n"]);
    expect((await collectError(fetchFn)).kind).toBe("network");
  });

  test("finish_reason error without an error object also throws", async () => {
    const { fetchFn } = streamingFetch([text("A"), data({ choices: [{ delta: {}, finish_reason: "error" }] })]);
    expect((await collectError(fetchFn)).kind).toBe("interrupted");
  });

  test("finish_reason length (the answer was cut off) throws interrupted", async () => {
    const { fetchFn } = streamingFetch([text("A long answ"), data({ choices: [{ delta: {}, finish_reason: "length" }] }), "data: [DONE]\n\n"]);
    expect((await collectError(fetchFn)).kind).toBe("interrupted");
  });

  test("finish_reason length with half-built tool arguments throws instead of returning the call", async () => {
    const { fetchFn } = streamingFetch([
      data({ choices: [{ delta: { tool_calls: [{ index: 0, id: "a", function: { name: "get_work_item", arguments: '{"id":' } }] } }] }),
      data({ choices: [{ delta: {}, finish_reason: "length" }] }),
    ]);
    expect((await collectError(fetchFn)).kind).toBe("interrupted");
  });
});

describe("OpenRouterProvider.stream: tool calls", () => {
  const call = (tc: Record<string, unknown>) => data({ choices: [{ delta: { tool_calls: [tc] } }] });

  test("builds the arguments from several deltas of one index", async () => {
    const { fetchFn } = streamingFetch([
      call({ index: 0, id: "a", function: { name: "get_work_item", arguments: '{"id"' } }),
      call({ index: 0, function: { arguments: ":12}" } }),
      call({ index: 1, id: "b", function: { name: "list_areas", arguments: "" } }),
      data({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }),
      "data: [DONE]\n\n",
    ]);
    const chunks = await collect(fetchFn);
    expect(chunks.at(-1)?.toolCalls).toEqual([
      { id: "a", name: "get_work_item", argumentsJson: '{"id":12}' },
      { id: "b", name: "list_areas", argumentsJson: "" },
    ]);
  });

  test("calls without an index stay separate", async () => {
    const { fetchFn } = streamingFetch([
      call({ id: "a", function: { name: "list_areas", arguments: "{}" } }),
      call({ id: "b", function: { name: "list_iterations", arguments: "{}" } }),
    ]);
    const chunks = await collect(fetchFn);
    expect(chunks.at(-1)?.toolCalls).toEqual([
      { id: "a", name: "list_areas", argumentsJson: "{}" },
      { id: "b", name: "list_iterations", argumentsJson: "{}" },
    ]);
  });

  test("an index-less delta without an id continues the last call", async () => {
    const { fetchFn } = streamingFetch([
      call({ id: "a", function: { name: "get_work_item", arguments: '{"id":' } }),
      call({ function: { arguments: "7}" } }),
    ]);
    const chunks = await collect(fetchFn);
    expect(chunks.at(-1)?.toolCalls).toEqual([{ id: "a", name: "get_work_item", argumentsJson: '{"id":7}' }]);
  });

  test("two calls that both say index 0 but have different ids stay separate", async () => {
    const { fetchFn } = streamingFetch([
      call({ index: 0, id: "a", function: { name: "list_areas", arguments: "{}" } }),
      call({ index: 0, id: "b", function: { name: "list_iterations", arguments: "{}" } }),
    ]);
    const chunks = await collect(fetchFn);
    expect(chunks.at(-1)?.toolCalls).toEqual([
      { id: "a", name: "list_areas", argumentsJson: "{}" },
      { id: "b", name: "list_iterations", argumentsJson: "{}" },
    ]);
  });

  test("a call without an id gets a generated one", async () => {
    const { fetchFn } = streamingFetch([call({ index: 0, function: { name: "list_areas", arguments: "{}" } })]);
    const [tc] = (await collect(fetchFn)).at(-1)?.toolCalls ?? [];
    expect(tc?.name).toBe("list_areas");
    expect(tc?.id).toMatch(/^call_/);
  });

  test("a tool call with blank arguments is sent back as {}", async () => {
    let body = "";
    const { fetchFn: inner } = streamingFetch([text("ok")]);
    const fetchFn = (async (url: string, init: RequestInit) => {
      body = String(init.body);
      return inner(url, init);
    }) as unknown as typeof fetch;
    await collect(fetchFn, {
      messages: [
        { role: "user", content: "hi" },
        { role: "assistant", content: "", toolCalls: [{ id: "a", name: "list_areas", argumentsJson: "" }] },
        { role: "tool", toolCallId: "a", content: "[]" },
      ],
    });
    const sent = JSON.parse(body) as { messages: { tool_calls?: { function: { arguments: string } }[] }[] };
    expect(sent.messages[1]?.tool_calls?.[0]?.function.arguments).toBe("{}");
  });
});

describe("OpenRouterProvider.stream: abort, time limits and cleanup", () => {
  /** A fetch whose stream sends the pieces, then stays open until canceled (it ignores the request's signal). */
  function hangingFetch(pieces: string[]): { fetchFn: typeof fetch; canceled: () => boolean } {
    let canceled = false;
    const fetchFn = (async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          for (const p of pieces) c.enqueue(enc.encode(p));
        },
        cancel() {
          canceled = true;
        },
      });
      return new Response(stream, { status: 200 });
    }) as unknown as typeof fetch;
    return { fetchFn, canceled: () => canceled };
  }

  test("the user's abort during streaming throws a plain ProviderError (no kind) and cancels the body", async () => {
    const ac = new AbortController();
    const { fetchFn, canceled } = hangingFetch([text("A")]);
    const p = new OpenRouterProvider({ apiKey: "k", baseUrl: "https://x", fetchFn });
    const it = p.stream([{ role: "user", content: "hi" }], { model: "m", signal: ac.signal, timeoutMs: 5000 })[Symbol.asyncIterator]();
    expect((await it.next()).value).toEqual({ text: "A" });
    ac.abort();
    const err = await it.next().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).kind).toBeUndefined();
    expect(canceled()).toBe(true);
  });

  test("already aborted: throws before any request", async () => {
    const ac = new AbortController();
    ac.abort();
    const fetchFn = vi.fn() as unknown as typeof fetch;
    await expect(collect(fetchFn, { signal: ac.signal })).rejects.toBeInstanceOf(ProviderError);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  test("a stream that goes quiet for longer than timeoutMs throws timeout", async () => {
    vi.useFakeTimers();
    const { fetchFn } = hangingFetch([text("A")]);
    const done = collectError(fetchFn, { timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1001);
    expect((await done).kind).toBe("timeout");
  });

  test("a steady stream longer than timeoutMs in total is not cut off (the limit is per pause)", async () => {
    vi.useFakeTimers();
    let ctrl!: ReadableStreamDefaultController<Uint8Array>;
    const fetchFn = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            ctrl = c;
          },
        }),
        { status: 200 },
      )) as unknown as typeof fetch;
    const result = collect(fetchFn, { timeoutMs: 1000 });
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(800);
      ctrl.enqueue(enc.encode(text(String(i))));
    }
    ctrl.close();
    const chunks = await result;
    expect(textOf(chunks)).toBe("01234");
    expect(chunks.at(-1)?.done).toBe(true);
  });

  test("the total cap stops a stream that keeps trickling forever", async () => {
    vi.useFakeTimers();
    let ctrl!: ReadableStreamDefaultController<Uint8Array>;
    const fetchFn = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            ctrl = c;
          },
        }),
        { status: 200 },
      )) as unknown as typeof fetch;
    const done = collectError(fetchFn, { timeoutMs: 60_000 });
    for (let t = 0; t <= STREAM_TOTAL_LIMIT_MS; t += 30_000) {
      await vi.advanceTimersByTimeAsync(30_000);
      try {
        ctrl.enqueue(enc.encode(text(".")));
      } catch {
        break;
      }
    }
    expect((await done).kind).toBe("timeout");
  });

  test("the body is canceled when the consumer stops early", async () => {
    const { fetchFn, canceled } = hangingFetch([text("A"), text("B")]);
    const p = new OpenRouterProvider({ apiKey: "k", baseUrl: "https://x", fetchFn });
    for await (const c of p.stream([{ role: "user", content: "hi" }], { model: "m", signal: new AbortController().signal, timeoutMs: 5000 })) {
      expect(c.text).toBe("A");
      break;
    }
    expect(canceled()).toBe(true);
  });
});
