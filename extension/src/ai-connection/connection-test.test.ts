import { describe, expect, test, vi } from "vitest";
import { isPrivateTarget, testConnection, type TestInput } from "./connection-test";

const OPENAI: TestInput = { provider: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1-mini", apiKey: "sk-test" };
const AZURE: TestInput = { provider: "azure-openai", baseUrl: "https://contoso.openai.azure.com/openai/v1", model: "gpt-4o", apiKey: "az-test" };
const OPENROUTER: TestInput = { provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4.1-mini", apiKey: "or-test" };
const LOCAL: TestInput = { provider: "openai-compatible", baseUrl: "http://localhost:11434/v1", model: "llama3", apiKey: "" };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A fetch that answers from the list in order and records every call. */
function fakeFetch(...answers: (Response | Error)[]) {
  return vi.fn<typeof fetch>(async () => {
    const next = answers.shift();
    if (!next) throw new Error("unexpected call");
    if (next instanceof Error) throw next;
    return next;
  });
}

const headersOf = (init: RequestInit | undefined) => new Headers(init?.headers);

describe("testConnection", () => {
  test("/models 200 with the model in the list → ok, modelListed true", async () => {
    const fetchFn = fakeFetch(json({ data: [{ id: "gpt-4o" }, { id: "gpt-4.1-mini" }] }));
    expect(await testConnection(OPENAI, fetchFn)).toEqual({ kind: "ok", modelListed: true });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/models");
    expect(init?.method ?? "GET").toBe("GET");
    expect(headersOf(init).get("Authorization")).toBe("Bearer sk-test");
  });

  test("/models 200 without the model → ok, modelListed false", async () => {
    const fetchFn = fakeFetch(json({ data: [{ id: "gpt-4o" }] }));
    expect(await testConnection(OPENAI, fetchFn)).toEqual({ kind: "ok", modelListed: false });
  });

  test("/models 200 that is not a list → ok without modelListed", async () => {
    const fetchFn = fakeFetch(json({ hello: "world" }));
    expect(await testConnection(OPENAI, fetchFn)).toEqual({ kind: "ok" });
  });

  test("/models 200 that isn't JSON doesn't prove the server: it falls back to chat", async () => {
    const fetchFn = fakeFetch(new Response("<html>proxy</html>", { status: 200 }), new Response("", { status: 404 }));
    expect(await testConnection(LOCAL, fetchFn)).toEqual({ kind: "notFound" });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn.mock.calls[1]![1]?.method).toBe("POST");
  });

  test("/models 404 then chat 200 → ok, two calls, the second a POST with no token limit", async () => {
    const fetchFn = fakeFetch(new Response("", { status: 404 }), json({ choices: [] }));
    expect(await testConnection(LOCAL, fetchFn)).toEqual({ kind: "ok" });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const [url, init] = fetchFn.mock.calls[1]!;
    expect(url).toBe("http://localhost:11434/v1/chat/completions");
    expect(init?.method).toBe("POST");
    // No max_tokens: reasoning deployments (o-series, GPT-5) reject it, and the features send no token limit either.
    expect(JSON.parse(String(init?.body))).toEqual({ model: "llama3", messages: [{ role: "user", content: "ping" }], stream: false });
  });

  test("/models 405 also falls back to chat", async () => {
    const fetchFn = fakeFetch(new Response("", { status: 405 }), json({}));
    expect(await testConnection(LOCAL, fetchFn)).toEqual({ kind: "ok" });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  test("/models 404 then chat 404 → notFound", async () => {
    const fetchFn = fakeFetch(new Response("", { status: 404 }), new Response("", { status: 404 }));
    expect(await testConnection(LOCAL, fetchFn)).toEqual({ kind: "notFound" });
  });

  test("azure-openai goes straight to chat with an api-key header", async () => {
    const fetchFn = fakeFetch(json({}));
    expect(await testConnection(AZURE, fetchFn)).toEqual({ kind: "ok" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe("https://contoso.openai.azure.com/openai/v1/chat/completions");
    expect(init?.method).toBe("POST");
    expect(headersOf(init).get("api-key")).toBe("az-test");
    expect(headersOf(init).get("Authorization")).toBeNull();
    expect(JSON.parse(String(init?.body))).toEqual({ model: "gpt-4o", messages: [{ role: "user", content: "ping" }], stream: false });
  });

  test("anthropic goes straight to chat with the direct browser access header", async () => {
    const fetchFn = fakeFetch(json({}));
    const input: TestInput = { provider: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-haiku-4-5", apiKey: "ak" };
    expect(await testConnection(input, fetchFn)).toEqual({ kind: "ok" });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe("https://api.anthropic.com/v1/chat/completions");
    expect(headersOf(init).get("anthropic-dangerous-direct-browser-access")).toBe("true");
  });

  describe("openrouter: /models is a public catalog, so the key is checked with /key", () => {
    /** Answers by path, so the order of the calls doesn't decide the result. */
    const byPath = (answers: Record<string, () => Response>) =>
      vi.fn<typeof fetch>(async (url) => {
        const path = String(url).replace("https://openrouter.ai/api/v1", "");
        const answer = answers[path];
        if (!answer) throw new Error(`unexpected call ${path}`);
        return answer();
      });

    test("a 200 from /models alone never gives ok: /key 401 → keyRefused", async () => {
      const fetchFn = byPath({ "/key": () => new Response("", { status: 401 }), "/models": () => json({ data: [{ id: "openai/gpt-4.1-mini" }] }) });
      expect(await testConnection(OPENROUTER, fetchFn)).toEqual({ kind: "keyRefused", status: 401 });
      const [url, init] = fetchFn.mock.calls[0]!;
      expect(url).toBe("https://openrouter.ai/api/v1/key");
      expect(init?.method ?? "GET").toBe("GET");
      expect(init?.redirect).toBe("error");
      expect(headersOf(init).get("Authorization")).toBe("Bearer or-test");
    });

    test("/key 200 then /models with the model → ok, modelListed true", async () => {
      const fetchFn = byPath({ "/key": () => json({ data: { label: "sk-or-v1-…" } }), "/models": () => json({ data: [{ id: "openai/gpt-4.1-mini" }] }) });
      expect(await testConnection(OPENROUTER, fetchFn)).toEqual({ kind: "ok", modelListed: true });
      expect(fetchFn.mock.calls.map(([url]) => url)).toEqual(["https://openrouter.ai/api/v1/key", "https://openrouter.ai/api/v1/models"]);
    });

    test("/key 200 then /models without the model → ok, modelListed false", async () => {
      const fetchFn = byPath({ "/key": () => json({ data: {} }), "/models": () => json({ data: [{ id: "x/y" }] }) });
      expect(await testConnection(OPENROUTER, fetchFn)).toEqual({ kind: "ok", modelListed: false });
    });

    test("/key 200 but /models fails → still ok (the key is proven), without a model note", async () => {
      const fetchFn = byPath({ "/key": () => json({ data: {} }), "/models": () => new Response("", { status: 500 }) });
      expect(await testConnection(OPENROUTER, fetchFn)).toEqual({ kind: "ok" });
    });

    test("/key 500 → status", async () => {
      const fetchFn = byPath({ "/key": () => new Response("", { status: 500 }) });
      expect(await testConnection(OPENROUTER, fetchFn)).toEqual({ kind: "status", status: 500 });
    });
  });

  test("a blank key sends no auth header", async () => {
    const fetchFn = fakeFetch(new Response("", { status: 404 }), json({}));
    await testConnection(LOCAL, fetchFn);
    for (const [, init] of fetchFn.mock.calls) {
      expect(headersOf(init).get("Authorization")).toBeNull();
      expect(headersOf(init).get("api-key")).toBeNull();
    }
  });

  test("fetch throws a TypeError for http://localhost:11434/v1 → blocked, privateTarget true", async () => {
    const fetchFn = fakeFetch(new TypeError("Failed to fetch"));
    expect(await testConnection(LOCAL, fetchFn)).toEqual({ kind: "blocked", privateTarget: true });
  });

  test("fetch throws for a public address → blocked, privateTarget false", async () => {
    const fetchFn = fakeFetch(new TypeError("Failed to fetch"));
    expect(await testConnection(OPENAI, fetchFn)).toEqual({ kind: "blocked", privateTarget: false });
  });

  test("a redirect is not followed: every call has redirect 'error', and the thrown redirect is blocked", async () => {
    const calls: RequestInit[] = [];
    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      calls.push(init ?? {});
      if (calls.length === 1) return new Response("", { status: 404 });
      // What a browser does with redirect: "error" when the server answers 302.
      throw new TypeError("Failed to fetch: redirect");
    });
    expect(await testConnection(LOCAL, fetchFn)).toEqual({ kind: "blocked", privateTarget: true });
    expect(calls).toHaveLength(2);
    for (const init of calls) {
      expect(init.redirect).toBe("error");
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  test("401 → keyRefused", async () => {
    const fetchFn = fakeFetch(new Response("", { status: 401 }));
    expect(await testConnection(OPENAI, fetchFn)).toEqual({ kind: "keyRefused", status: 401 });
  });

  test("403 on chat → keyRefused", async () => {
    const fetchFn = fakeFetch(new Response("", { status: 403 }));
    expect(await testConnection(AZURE, fetchFn)).toEqual({ kind: "keyRefused", status: 403 });
  });

  test("another status → status", async () => {
    const fetchFn = fakeFetch(new Response("", { status: 500 }));
    expect(await testConnection(OPENAI, fetchFn)).toEqual({ kind: "status", status: 500 });
  });

  test("no answer within the time limit → timeout", async () => {
    // A fetch that never answers, but honors its signal like the browser's does.
    const fetchFn = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
        }),
    );
    expect(await testConnection(OPENAI, fetchFn, 20)).toEqual({ kind: "timeout" });
  });

  test("the key never appears in the result", async () => {
    const fetchFn = fakeFetch(new TypeError("Failed to fetch sk-test"));
    expect(JSON.stringify(await testConnection(OPENAI, fetchFn))).not.toContain("sk-test");
  });
});

describe("isPrivateTarget", () => {
  test.each([
    "http://localhost:11434/v1",
    "http://127.0.0.1:8080/v1",
    "http://127.255.0.9/v1",
    "http://[::1]:8000/v1",
    "https://10.1.2.3/v1",
    "https://172.16.0.1/v1",
    "https://172.31.255.255/v1",
    "https://192.168.1.10/v1",
    "https://llm.local/v1",
    "http://169.254.1.2/v1",
    "http://[fc00::1]/v1",
    "http://[fd12:3456::1]:8000/v1",
    "http://[fe80::1]/v1",
    "http://[febf::1]/v1",
  ])("%s is private", (url) => {
    expect(isPrivateTarget(url)).toBe(true);
  });

  test.each(["https://api.openai.com/v1", "https://172.32.0.1/v1", "https://172.15.0.1/v1", "https://11.0.0.1/v1", "https://192.169.0.1/v1", "https://local.example.com/v1", "http://169.255.0.1/v1", "http://[2001:db8::1]/v1", "http://[fec0::1]/v1", "http://[f00d::1]/v1", "not a url"])(
    "%s is not private",
    (url) => {
      expect(isPrivateTarget(url)).toBe(false);
    },
  );
});
