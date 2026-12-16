import { describe, expect, test, vi } from "vitest";
import type { SseChunk } from "@boardmate/shared";
import type { ChatMessage, ChatProvider, ProviderChunk, StreamOptions } from "../../chat-provider";
import { MAX_TOOL_ROUNDS, runChatLoop } from "./chat-loop";
import type { ToolExecContext, ToolResult } from "./tool-common";

type Round = { messages: ChatMessage[]; opts: StreamOptions };

/** A provider that answers each round with `script(roundIndex, opts)` and records what it was sent. */
function fakeProvider(script: (round: number, opts: StreamOptions) => ProviderChunk[]): { provider: ChatProvider; rounds: Round[] } {
  const rounds: Round[] = [];
  const provider: ChatProvider = {
    name: "fake",
    async *stream(messages, opts) {
      const round = rounds.length;
      rounds.push({ messages: messages.map((m) => ({ ...m })), opts });
      for (const c of script(round, opts)) yield c;
    },
  };
  return { provider, rounds };
}

const toolRound = (n: number, round: number): ProviderChunk[] => [
  {
    toolCalls: Array.from({ length: n }, (_, i) => ({ id: `c${round}_${i}`, name: "list_areas", argumentsJson: "{}" })),
    tokensIn: 1,
    tokensOut: 1,
  },
];
const answer = (text: string): ProviderChunk[] => [{ text }, { done: true, tokensIn: 1, tokensOut: 1 }];

function run(provider: ChatProvider, opts: { maxToolCalls?: number; signal?: AbortSignal; executeTool?: (name: string) => Promise<ToolResult> } = {}) {
  const written: SseChunk[] = [];
  const executeTool = vi.fn(opts.executeTool ?? (async () => ({ ok: true, content: "[]" }) as ToolResult));
  const result = runChatLoop({
    provider,
    messages: [{ role: "user", content: "What areas are there?" }],
    model: "m",
    signal: opts.signal ?? new AbortController().signal,
    timeoutMs: 5000,
    maxToolCalls: opts.maxToolCalls ?? 8,
    executeTool,
    toolCtx: {} as ToolExecContext,
    write: (c) => written.push(c),
  });
  return { result, written, executeTool };
}

describe("runChatLoop", () => {
  test("the tool-call cap: calls over the cap aren't run, get an error result, and a last round without tools answers", async () => {
    const { provider, rounds } = fakeProvider((round, opts) => (opts.toolChoice === "none" ? answer("Done.") : toolRound(3, round)));
    const { result, written, executeTool } = run(provider, { maxToolCalls: 4 });
    const r = await result;
    expect(r.outcome).toBe("ok");
    expect(executeTool).toHaveBeenCalledTimes(4);
    // Round 2 sent 3 calls; the 5th and 6th over the cap got an error result instead of running.
    const last = rounds.at(-1)!;
    expect(last.opts.toolChoice).toBe("none");
    const capped = last.messages.filter((m) => m.role === "tool" && m.content.startsWith("Error: too many tool calls"));
    expect(capped).toHaveLength(2);
    expect(written.at(-1)).toEqual({ type: "done" });
  });

  test("the round cap: after MAX_TOOL_ROUNDS tool rounds the next round may not call tools", async () => {
    const { provider, rounds } = fakeProvider((round, opts) => (opts.toolChoice === "none" ? answer("Here.") : toolRound(1, round)));
    const r = await run(provider, { maxToolCalls: 100 }).result;
    expect(r.outcome).toBe("ok");
    expect(rounds).toHaveLength(MAX_TOOL_ROUNDS + 1);
    expect(rounds.slice(0, MAX_TOOL_ROUNDS).every((x) => x.opts.toolChoice === undefined)).toBe(true);
    expect(rounds.at(-1)?.opts.toolChoice).toBe("none");
  });

  test("tool calls in the forced last round end the turn with an error", async () => {
    const { provider } = fakeProvider((round) => toolRound(1, round));
    const { result, written } = run(provider, { maxToolCalls: 100 });
    expect((await result).outcome).toBe("error");
    expect(written.at(-1)).toMatchObject({ type: "error" });
  });

  test("an abort during the stream ends the turn as aborted without done", async () => {
    const ac = new AbortController();
    const provider: ChatProvider = {
      name: "fake",
      async *stream() {
        yield { text: "Hel" };
        ac.abort();
        yield { text: "lo" };
        yield { done: true };
      },
    };
    const { result, written } = run(provider, { signal: ac.signal });
    expect((await result).outcome).toBe("aborted");
    expect(written.some((c) => c.type === "done")).toBe(false);
  });

  test("an abort while a tool runs ends the turn as aborted", async () => {
    const ac = new AbortController();
    const { provider, rounds } = fakeProvider((round) => (round === 0 ? toolRound(1, round) : answer("x")));
    const { result, written } = run(provider, {
      signal: ac.signal,
      executeTool: async () => {
        ac.abort();
        return { ok: true, content: "[]" };
      },
    });
    expect((await result).outcome).toBe("aborted");
    expect(rounds.length).toBeLessThanOrEqual(2);
    expect(written.some((c) => c.type === "done" || c.type === "delta")).toBe(false);
  });

  test("a correction round after an empty answer doesn't send an empty assistant message", async () => {
    // Round 1 mentions an id no tool returned, round 2 answers with no text: the grounding check asks for a correction.
    const { provider, rounds } = fakeProvider((round) =>
      round === 0
        ? [{ text: "Looking at #4711." }, ...toolRound(1, round)]
        : round === 1
          ? [{ done: true, tokensIn: 1, tokensOut: 0 }]
          : answer("Corrected."),
    );
    const r = await run(provider).result;
    expect(r.outcome).toBe("ok");
    expect(r.groundingNet).toBe(true);
    const correction = rounds[2]!;
    expect(correction.messages.some((m) => m.role === "assistant" && m.content === "" && !m.toolCalls?.length)).toBe(false);
    expect(correction.messages.at(-1)?.role).toBe("user");
  });
});
