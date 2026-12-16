// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { OpenRouterProvider } from "./openai-compatible";
import { collectAnswer } from "./collect-answer";

// Everything here also runs in the extension's browser iframe, with the customer's AI key in it.

describe("the AI code that runs in the browser", () => {
  const dir = __dirname;
  const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

  test("exists", () => {
    expect(files).toEqual(expect.arrayContaining(["chat-provider.ts", "collect-answer.ts", "openai-compatible.ts", "engine/chat/tools.ts"]));
  });

  test.each(files)("%s uses nothing that only exists on a server, and never logs", (file) => {
    const code = readFileSync(join(dir, file), "utf8");
    expect(code).not.toMatch(/from "node:|require\(|\bBuffer\b|\bprocess\.|\bconsole\./);
  });

  test.each(files)("%s never imports the backend", (file) => {
    expect(readFileSync(join(dir, file), "utf8")).not.toMatch(/from "[^"]*backend\//);
  });

  test("a redirect never takes the key along", async () => {
    const seen: RequestInit[] = [];
    const fetchFn = vi.fn(async (_u: string, init: RequestInit) => {
      seen.push(init);
      return new Response(JSON.stringify({ data: [] }));
    });
    const provider = new OpenRouterProvider({ apiKey: "k", baseUrl: "https://ai.example/v1", fetchFn: fetchFn as unknown as typeof fetch });
    await provider.listModels(new AbortController().signal);
    await collectAnswer(provider, [{ role: "user", content: "hi" }], { model: "m", signal: new AbortController().signal, timeoutMs: 1000 });
    expect(seen).toHaveLength(2);
    for (const init of seen) expect(init.redirect).toBe("error");
  });

  test("a long error body is cut without Buffer, and its text never reaches the error", async () => {
    const fetchFn = (async () => new Response(`secret-${"x".repeat(100_000)}`, { status: 500 })) as unknown as typeof fetch;
    const provider = new OpenRouterProvider({ apiKey: "k", baseUrl: "https://ai.example/v1", fetchFn });
    const answer = await collectAnswer(provider, [{ role: "user", content: "hi" }], { model: "m", signal: new AbortController().signal, timeoutMs: 1000 });
    expect(answer.error).toBeDefined();
    expect(String((answer.error as Error).message)).not.toContain("secret-");
  });

  test("an empty key sends no key header at all", async () => {
    const seen: RequestInit[] = [];
    const fetchFn = vi.fn(async (_u: string, init: RequestInit) => {
      seen.push(init);
      return new Response(JSON.stringify({ data: [] }));
    });
    for (const auth of ["bearer", "api-key"] as const) {
      const provider = new OpenRouterProvider({ apiKey: "", baseUrl: "http://localhost:11434/v1", auth, name: "openai-compatible", fetchFn: fetchFn as unknown as typeof fetch });
      await provider.listModels(new AbortController().signal);
      await collectAnswer(provider, [{ role: "user", content: "hi" }], { model: "m", signal: new AbortController().signal, timeoutMs: 1000 });
    }
    expect(seen).toHaveLength(4);
    for (const init of seen) {
      const headers = new Headers(init.headers);
      expect(headers.has("Authorization")).toBe(false);
      expect(headers.has("api-key")).toBe(false);
    }
  });

  test("a server that doesn't answer the browser (no CORS headers) counts as unreachable", async () => {
    const fetchFn = (async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch;
    const provider = new OpenRouterProvider({ apiKey: "", baseUrl: "http://localhost:11434/v1", name: "openai-compatible", fetchFn });
    const answer = await collectAnswer(provider, [{ role: "user", content: "hi" }], { model: "m", signal: new AbortController().signal, timeoutMs: 1000 });
    expect((answer.error as { kind?: string }).kind).toBe("network");
  });
});
