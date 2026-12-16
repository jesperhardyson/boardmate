// @vitest-environment node
import { describe, expect, test } from "vitest";
import { DEFAULT_DOC_CAPABILITIES, type CompleteRequest, type SseChunk } from "@boardmate/shared";
import type { KeyConnection } from "../ai-connection/connection";
import { adoUrlsFor } from "@boardmate/shared/src/ai/engine/auth/ado-urls";
import { CONNECTION } from "../i18n/en-connection";
import { localCompleteStream, type LocalCompleteDeps } from "./local-complete";

const AI = "https://openrouter.ai/api/v1";
const EXT = "https://extmgmt.dev.azure.com/my-org";
const PROJECT = "11111111-2222-3333-4444-555555555555";
const connection: KeyConnection = { source: "personal", provider: "openrouter", model: "m1", apiKey: "ai-secret", baseUrl: AI, auth: "bearer" };

const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const sse = (body: string) => new Response(body, { headers: { "content-type": "text/event-stream" } });
const answer = (t: string) => sse(`${line({ choices: [{ delta: { content: t } }] })}${line({ choices: [{ delta: {}, finish_reason: "stop" }] })}data: [DONE]\n\n`);

interface Call {
  url: string;
  auth?: string;
  redirect?: string;
  body?: string;
}

/** The AI service, Extension Data with `templates` (org collection) and Azure DevOps with work item 7 in the project. */
function services(opts: { ai?: () => Response; templates?: unknown[] } = {}) {
  const calls: Call[] = [];
  const fetchFn = (async (u: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url: u, auth: headers.Authorization, redirect: init.redirect as string, body: init.body as string });
    if (u.startsWith(AI)) return (opts.ai ?? (() => answer("Better text")))();
    if (u.startsWith(EXT) && u.includes("/prompt-templates-org/")) return Response.json({ count: 0, value: opts.templates ?? [] });
    if (u.startsWith(EXT)) return new Response(null, { status: 404 });
    if (u.includes("/wiql")) return Response.json({ workItems: [{ id: 7 }] });
    if (u.includes("/workitemsbatch")) return Response.json({ value: [{ id: 7, fields: { "System.Title": "Login fails", "System.Description": "<p>It breaks</p>" } }] });
    if (u.includes("/_apis/wit/fields")) return Response.json({ value: [{ referenceName: "System.Description", type: "html" }] });
    return Response.json({ value: [] });
  }) as unknown as typeof fetch;
  return { calls, fetchFn, aiCalls: () => calls.filter((c) => c.url.startsWith(AI)) };
}

const req: CompleteRequest = { projectId: PROJECT, workItemId: 7, feature: "description", fieldContent: "It breaks" };

const deps = (s: ReturnType<typeof services>, over: Partial<LocalCompleteDeps> = {}): LocalCompleteDeps => ({
  connection,
  getToken: async () => "ado-token",
  getAdoUrls: async () => adoUrlsFor("my-org"),
  session: { orgName: "my-org", orgId: "org-id", user: { id: "user-id" } },
  extension: { publisherId: "Hardyson", extensionId: "boardmate" },
  readProjectContext: async () => "We say colour.",
  readCapabilities: async () => DEFAULT_DOC_CAPABILITIES,
  signal: new AbortController().signal,
  fetchFn: s.fetchFn,
  ...over,
});

const run = async (s: ReturnType<typeof services>, r: CompleteRequest = req, over: Partial<LocalCompleteDeps> = {}) => {
  const chunks: SseChunk[] = [];
  for await (const c of localCompleteStream(r, deps(s, over))) chunks.push(c);
  return chunks;
};

const sentMessages = (c: Call) => (JSON.parse(c.body!) as { model: string; messages: { role: string; content: string }[] }).messages;

describe("localCompleteStream", () => {
  test("streams the answer and done, with no server call", async () => {
    const s = services();
    const chunks = await run(s);
    expect(chunks).toEqual([{ type: "delta", text: "Better text" }, { type: "done" }]);
    expect(s.calls.some((c) => c.url.includes("/ai/complete"))).toBe(false);
    expect(JSON.parse(s.aiCalls()[0]!.body!).model).toBe("m1");
  });

  test("the ADO token only goes to Azure DevOps, the AI key only to the AI service, and no call follows a redirect", async () => {
    const s = services();
    await run(s);
    for (const c of s.calls) {
      expect(c.redirect).toBe("error");
      if (c.url.startsWith(AI)) expect(c.auth).toBe("Bearer ai-secret");
      else expect(c.auth).toBe("Bearer ado-token");
    }
  });

  test("the field's content stays in the user message, the project context in the system message", async () => {
    const s = services();
    await run(s);
    const [system, user] = sentMessages(s.aiCalls()[0]!);
    expect(system!.content).toContain("We say colour.");
    expect(system!.content).not.toContain("It breaks");
    expect(user!.content).toContain("It breaks");
  });

  test("an organization template from Extension Data is used by id", async () => {
    const s = services({ templates: [{ id: "tmpl:t1", feature: "description", title: "Rewrite", description: "", system: "Rewrite like a pirate." }] });
    await run(s, { ...req, templateId: "t1" });
    expect(sentMessages(s.aiCalls()[0]!)[0]!.content).toContain("Rewrite like a pirate.");
    expect(s.calls.some((c) => c.url.startsWith(`${EXT}/_apis/ExtensionManagement/InstalledExtensions/Hardyson/boardmate/`))).toBe(true);
  });

  test("an invalid request ends with an error and calls nothing", async () => {
    const s = services();
    const chunks = await run(s, { ...req, target: "not a ref!" });
    expect(chunks).toEqual([{ type: "error", message: "invalid request" }]);
    expect(s.calls).toEqual([]);
  });

  test("a work item outside the project stops a test run before the AI service", async () => {
    const s = services();
    const fetchFn = (async (u: string, init?: RequestInit) => (u.includes("/wiql") ? Response.json({ workItems: [] }) : s.fetchFn(u, init))) as typeof fetch;
    const chunks = await run(s, { ...req, inlineTemplate: { feature: "description", system: "Do it." } }, { fetchFn });
    expect(chunks).toEqual([{ type: "error", message: "the work item is not in the project" }]);
    expect(s.aiCalls()).toEqual([]);
  });

  test("a failed read of the project's settings sends nothing", async () => {
    const s = services();
    const chunks = await run(s, req, { readProjectContext: () => Promise.reject(new Error("boom")) });
    expect(chunks).toEqual([{ type: "error", message: CONNECTION.contextFailed }]);
    expect(s.aiCalls()).toEqual([]);
  });

  test("unknown ADO addresses end with the context error and call nothing", async () => {
    const s = services();
    const chunks = await run(s, req, { getAdoUrls: async () => null });
    expect(chunks).toEqual([{ type: "error", message: CONNECTION.contextFailed }]);
    expect(s.calls).toEqual([]);
  });

  test("a rejected key gives the error for that key", async () => {
    const s = services({ ai: () => new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 }) });
    const chunks = await run(s);
    expect(chunks.at(-1)).toMatchObject({ type: "error" });
    expect(chunks.some((c) => c.type === "done")).toBe(false);
  });

  test("an aborted run sends nothing to the AI service", async () => {
    const s = services();
    const ctrl = new AbortController();
    ctrl.abort();
    const chunks = await run(s, req, { signal: ctrl.signal });
    expect(chunks).toEqual([]);
    expect(s.aiCalls()).toEqual([]);
  });
});
