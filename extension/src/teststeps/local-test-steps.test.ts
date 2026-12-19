// @vitest-environment node
import { describe, expect, test } from "vitest";
import { suggestTestStepsLocally } from "./local-test-steps";
import { ADO_NOT_RESPONDING } from "@boardmate/shared/src/ai/engine/ado-fetch";
import type { KeyConnection } from "../ai-connection/connection";

const ADO = "https://dev.azure.com/org";
const AI = "https://openrouter.ai/api/v1";
const STEPS = "Microsoft.VSTS.TCM.Steps";
const connection: KeyConnection = { source: "shared", provider: "openrouter", model: "m1", apiKey: "ai-secret", baseUrl: AI, auth: "bearer" };

const sse = (text: string) =>
  new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const GOOD = JSON.stringify({ steps: [{ action: "Sign in", expected: "The start page shows" }] });

function fakeServices(opts: { itemStatus?: number; fields?: Record<string, unknown>; typeFields?: string[]; ai?: () => Response } = {}) {
  const calls: { url: string; auth?: string; apiKey?: string; redirect?: string; body?: string }[] = [];
  const fetchFn = (async (u: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url: u, ...(headers.Authorization ? { auth: headers.Authorization } : {}), redirect: init.redirect as string, ...(typeof init.body === "string" ? { body: init.body } : {}) });
    if (u.startsWith(AI)) return (opts.ai ?? (() => sse(GOOD)))();
    if (u.includes("/workitems/")) {
      if (opts.itemStatus) return new Response("{}", { status: opts.itemStatus });
      return Response.json({ id: 5, rev: 3, fields: { "System.Title": "Pick up", "System.WorkItemType": "Test Case", [STEPS]: "", ...opts.fields }, relations: [] });
    }
    if (u.includes("/wiql")) return Response.json({ workItems: [{ id: 5 }] });
    if (u.includes("/fields")) return Response.json({ value: (opts.typeFields ?? [STEPS, "System.Description"]).map((referenceName) => ({ referenceName })) });
    return new Response("{}", { status: 500 });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

const run = (s: ReturnType<typeof fakeServices>) =>
  suggestTestStepsLocally("11111111-2222-3333-4444-555555555555", 5, { connection, getToken: async () => "ado-token", adoBaseUrl: ADO, fetchFn: s.fetchFn });

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as Error & { code?: string; retryAfter?: number };
  }
  throw new Error("expected a failure");
};

describe("suggestTestStepsLocally", () => {
  test("gives the test steps response shape", async () => {
    const r = await run(fakeServices());
    expect(r).toMatchObject({ rev: 3, title: "Pick up", mode: "write", base: { items: [] }, basis: { requirements: [], siblings: 0, shared: [] } });
    expect(r.suggested).toMatchObject([{ kind: "step", action: "Sign in", expected: "The start page shows" }]);
  });

  test("the ADO token only goes to Azure DevOps and the AI key only to the AI service", async () => {
    const s = fakeServices();
    await run(s);
    const ai = s.calls.filter((c) => c.url.startsWith(AI));
    expect(ai).toHaveLength(1);
    expect(ai[0]!.auth).toBe("Bearer ai-secret");
    for (const c of s.calls.filter((x) => !x.url.startsWith(AI))) {
      expect(c.url.startsWith(ADO)).toBe(true);
      expect(c.auth).toBe("Bearer ado-token");
    }
    expect(JSON.stringify(ai[0]!.body)).not.toContain("ado-token");
  });

  test("every call forbids redirects", async () => {
    const s = fakeServices();
    await run(s);
    for (const c of s.calls) expect(c.redirect).toBe("error");
  });

  test.each([
    ["not found", { itemStatus: 404 }, undefined, "work item not found"],
    ["no access looks the same", { itemStatus: 403 }, undefined, "work item not found"],
    ["not a test case", { typeFields: ["System.Description"] }, "not-a-test-case", "Test steps are for test cases."],
    ["unreadable steps", { fields: { [STEPS]: "<nonsense" } }, "steps-unreadable", "The steps use a format Boardmate can't read, so they are left as they are."],
  ])("%s never reaches the model", async (_n, opts, code, message) => {
    const s = fakeServices(opts);
    const e = await failure(run(s));
    expect(e.message).toBe(message);
    expect(e.code).toBe(code);
    expect(s.calls.some((c) => c.url.startsWith(AI))).toBe(false);
  });

  test("Azure DevOps being down reads in the page's language", async () => {
    globalThis.__bmStrings = { engine: { "engine.notResponding": "Not responding (sv)", "engine.pairNotConfigured": "Pair missing (sv)", "engine.createForbidden": "No permission (sv)", "engine.insightsOff": "Turned off (sv)" } };
    try {
      expect((await failure(run(fakeServices({ itemStatus: 500 })))).message).toBe("Not responding (sv)");
    } finally {
      globalThis.__bmStrings = undefined;
    }
  });

  test("Azure DevOps being down gets its own message", async () => {
    const s = fakeServices({ itemStatus: 500 });
    expect((await failure(run(s))).message).toBe(ADO_NOT_RESPONDING);
  });

  test.each([
    [401, "ai-configuration"],
    [402, "ai-quota"],
    [429, "ai-overloaded"],
  ])("a provider %i gives a clear message with no body text", async (status, code) => {
    const s = fakeServices({ ai: () => new Response('{"error":"body-text ai-secret"}', { status }) });
    const e = await failure(run(s));
    expect(e.code).toBe(code);
    expect(e.message).not.toContain("body-text");
    expect(e.message).not.toContain("ai-secret");
  });

  test.each([
    [401, "shared", "The AI service didn't accept the organization's shared key. It may be wrong, expired or removed. Ask your administrator to replace it."],
    [403, "shared", "The AI service refused the request with the organization's shared key. The key may not be allowed to use this model. Ask your administrator to check it."],
    [401, "personal", "The AI service didn't accept your key. It may be wrong, expired or removed. Use Change key to replace it."],
    [403, "personal", "The AI service refused the request with your key. The key may not be allowed to use this model. Use Change key to replace it."],
  ] as const)("a provider %i with a %s key says which key and what it means", async (status, source, message) => {
    const s = fakeServices({ ai: () => new Response("{}", { status }) });
    const e = await failure(suggestTestStepsLocally("11111111-2222-3333-4444-555555555555", 5, { connection: { ...connection, source }, getToken: async () => "ado-token", adoBaseUrl: ADO, fetchFn: s.fetchFn }));
    expect(e.code).toBe("ai-configuration");
    expect(e.message).toBe(message);
  });

  test("an answer that fails the check says so", async () => {
    const e = await failure(run(fakeServices({ ai: () => sse("not json at all") })));
    expect(e.message).toBe("The AI response could not be used, try again");
  });

  test("closing the dialog (its signal) stops an Azure DevOps read that hangs", async () => {
    const ac = new AbortController();
    const seen: (AbortSignal | undefined)[] = [];
    const fetchFn = ((_u: string, init: RequestInit = {}) => {
      seen.push(init.signal ?? undefined);
      return new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    }) as unknown as typeof fetch;
    const pending = failure(suggestTestStepsLocally("11111111-2222-3333-4444-555555555555", 5, { connection, getToken: async () => "ado-token", adoBaseUrl: ADO, fetchFn, signal: ac.signal }));
    await new Promise((r) => setTimeout(r, 0));
    expect(seen.length).toBeGreaterThan(0);
    ac.abort();
    await pending;
    expect(seen.every((s) => s?.aborted)).toBe(true);
  });

  test("the dialog's signal reaches the AI call and the type's field read", async () => {
    const ac = new AbortController();
    const s = fakeServices();
    const signals: { url: string; signal?: AbortSignal | null }[] = [];
    const fetchFn = ((u: string, init: RequestInit = {}) => {
      signals.push({ url: u, signal: init.signal });
      return s.fetchFn(u, init);
    }) as unknown as typeof fetch;
    await suggestTestStepsLocally("11111111-2222-3333-4444-555555555555", 5, { connection, getToken: async () => "ado-token", adoBaseUrl: ADO, fetchFn, signal: ac.signal });
    ac.abort();
    expect(signals.length).toBeGreaterThan(0);
    for (const c of signals) expect(c.signal?.aborted, c.url).toBe(true);
  });
});
