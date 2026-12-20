// @vitest-environment node
import { describe, expect, test, vi } from "vitest";
import { DEFAULT_CODE_SETTINGS, DEFAULT_DOC_CAPABILITIES, type ChatRequest, type SseChunk } from "@boardmate/shared";
import type { KeyConnection } from "../ai-connection/connection";
import { CONNECTION } from "../i18n/en-connection";
import { adoUrlsFor } from "@boardmate/shared/src/ai/engine/auth/ado-urls";
import { questionFromHistory, type CapturedTurn } from "../chat/test-questions";
import { LOCAL_CHAT_FEATURES, LOCAL_CHAT_TOOL_NAMES, LOCAL_HUB_CHAT_FEATURES, localChatStream, type LocalChatDeps } from "./local-chat";

const AI = "https://openrouter.ai/api/v1";
const ADO = "https://dev.azure.com/my-org";
const connection: KeyConnection = { source: "shared", provider: "openrouter", model: "m1", apiKey: "ai-secret", baseUrl: AI, auth: "bearer" };

const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const sse = (body: string) => new Response(body, { headers: { "content-type": "text/event-stream" } });
const text = (t: string) => sse(`${line({ choices: [{ delta: { content: t } }] })}${line({ choices: [{ delta: {}, finish_reason: "stop" }] })}data: [DONE]\n\n`);
const toolCall = (name: string, args: unknown) =>
  sse(`${line({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name, arguments: JSON.stringify(args) } }] } }] })}${line({ choices: [{ delta: {}, finish_reason: "tool_calls" }] })}data: [DONE]\n\n`);

interface Call {
  url: string;
  auth?: string;
  redirect?: string;
  method?: string;
  body?: string;
  signal?: AbortSignal;
}

/** Answers the AI address from `ai`, one per call, and Azure DevOps with one work item in the project. */
function services(ai: (() => Response)[]) {
  const calls: Call[] = [];
  let next = 0;
  const fetchFn = (async (u: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url: u, auth: headers.Authorization, redirect: init.redirect as string, method: init.method, body: init.body as string, signal: init.signal ?? undefined });
    if (u.startsWith(AI)) return (ai[next++] ?? (() => text("done")))();
    // The project-scoped check that a work item is in the project.
    if (u.includes("/wiql")) return Response.json({ workItems: [{ id: 5 }] });
    if (u.includes("/workitems/5")) return Response.json({ id: 5, rev: 1, fields: { "System.Title": "Pick up", "System.WorkItemType": "Bug", "System.State": "New", "System.TeamProject": "Proj" }, relations: [] });
    return Response.json({ value: [], workItems: [] });
  }) as unknown as typeof fetch;
  return { calls, fetchFn, aiCalls: () => calls.filter((c) => c.url.startsWith(AI)) };
}

const req: ChatRequest = {
  projectId: "11111111-2222-3333-4444-555555555555",
  projectName: "Proj",
  messages: [{ role: "user", content: "What is #5?" }],
  clientFeatures: [...LOCAL_HUB_CHAT_FEATURES],
};

const deps = (s: ReturnType<typeof services>, over: Partial<LocalChatDeps> = {}): LocalChatDeps => ({
  connection,
  getToken: async () => "ado-token",
  getAdoUrls: async () => adoUrlsFor("my-org"),
  orgName: "my-org",
  orgId: "org-id",
  user: { id: "user-id", displayName: "A User" },
  readProjectContext: async () => "We say colour.",
  readFieldRoles: async () => null,
  readCapabilities: async () => DEFAULT_DOC_CAPABILITIES,
  readCodeSettings: async () => DEFAULT_CODE_SETTINGS,
  signal: new AbortController().signal,
  fetchFn: s.fetchFn,
  ...over,
});

const run = async (s: ReturnType<typeof services>, over: Partial<LocalChatDeps> = {}, request: ChatRequest = req) => {
  const chunks: SseChunk[] = [];
  for await (const c of localChatStream(request, deps(s, over))) chunks.push(c);
  return chunks;
};

/** The calls that could change something in Azure DevOps. WIQL and workitemsbatch are reads sent as POST. */
const writes = (s: ReturnType<typeof services>) =>
  s.calls.filter((c) => !c.url.startsWith(AI) && c.method !== undefined && c.method !== "GET" && !/\/(wiql|workitemsbatch)\?/.test(c.url));

const sentBody = (c: Call) => JSON.parse(c.body!) as { model: string; tools?: { function: { name: string } }[]; messages: { role: string; content: string }[] };

describe("localChatStream", () => {
  test("gives meta, text and done, and only calls the AI service", async () => {
    const s = services([() => text("Hello")]);
    const chunks = await run(s);
    expect(chunks[0]).toEqual({ type: "meta", contextActive: true, model: "m1" });
    expect(chunks).toContainEqual(expect.objectContaining({ type: "delta" }));
    expect(chunks.at(-1)).toEqual({ type: "done" });
    expect(s.calls.every((c) => c.url.startsWith(AI) || c.url.startsWith("https://"))).toBe(true);
    expect(s.calls.some((c) => c.url.includes("/ai/chat"))).toBe(false);
  });

  test("the turns' marks reach the history window: a stopped question followed by a new one is dropped", async () => {
    const s = services([() => text("Hello")]);
    await run(s, {}, { ...req, messages: [{ role: "user", content: "Old question", interrupted: true }, { role: "user", content: "New question" }] });
    const sent = sentBody(s.aiCalls()[0]!).messages.map((m) => m.content).join("\n");
    expect(sent).toContain("New question");
    expect(sent).not.toContain("Old question");
  });

  test("offers the allowlisted tools, without the test plan tools until the conversation is about testing", async () => {
    const s = services([() => text("Hello")]);
    await run(s);
    const names = sentBody(s.aiCalls()[0]!).tools!.map((t) => t.function.name);
    expect(names.every((n) => LOCAL_CHAT_TOOL_NAMES.has(n))).toBe(true);
    expect(names).toEqual(expect.arrayContaining(["get_work_item", "propose_field_update", "propose_create_work_item", "propose_plan", "propose_comment", "list_fields"]));
    expect(names).not.toContain("propose_create_test_suite");
  });

  test("offers the test plan tools when the user talks about tests", async () => {
    const s = services([() => text("Hello")]);
    await run(s, {}, { ...req, messages: [{ role: "user", content: "Add the test cases to the regression suite" }] });
    const names = sentBody(s.aiCalls()[0]!).tools!.map((t) => t.function.name);
    expect(names).toEqual(expect.arrayContaining(["list_test_plans", "propose_add_test_cases_to_suite", "propose_create_test_suite"]));
  });

  test("with the default settings: the wiki, no code, and never the Azure DevOps help", async () => {
    const s = services([() => text("Hello")]);
    await run(s, {}, { ...req, messages: [{ role: "user", content: "Write release notes to the wiki from the code and docs" }] });
    const names = sentBody(s.aiCalls()[0]!).tools!.map((t) => t.function.name);
    expect(names).toEqual(expect.arrayContaining(["search_docs", "get_doc", "list_doc_sources", "propose_wiki_page"]));
    for (const n of ["search_ado_docs", "get_ado_doc", "search_code", "get_file", "list_pull_requests", "list_builds", "get_build_log"]) expect(names).not.toContain(n);
  });

  const offeredFor = async (content: string, clientFeatures = [...LOCAL_HUB_CHAT_FEATURES]) => {
    const s = services([() => text("Hello")]);
    await run(s, {}, { ...req, clientFeatures, messages: [{ role: "user", content }] });
    return sentBody(s.aiCalls()[0]!).tools!.map((t) => t.function.name);
  };

  test("offers the sprint's capacity, and Analytics and attachments only when the conversation is about them", async () => {
    const plain = await offeredFor("What is #5?");
    expect(plain).toContain("get_sprint_capacity");
    for (const n of ["get_velocity", "get_burndown", "get_flow_metrics", "get_work_item_attachment"]) expect(plain).not.toContain(n);
    expect(await offeredFor("What was our velocity over the last 3 sprints?")).toEqual(expect.arrayContaining(["get_velocity", "get_burndown", "get_flow_metrics"]));
    expect(await offeredFor("Read the log attached to #5")).toContain("get_work_item_attachment");
  });

  test("the question card is offered to the hub, not to the sidebar, and features it doesn't know are dropped", async () => {
    expect(await offeredFor("What is #5?")).toContain("ask_user");
    expect(await offeredFor("What is #5?", [...LOCAL_CHAT_FEATURES])).not.toContain("ask_user");
    const unknown = await offeredFor("What is #5?", ["model-levels", "item-card"] as never);
    for (const n of ["search_docs", "propose_plan", "ask_user"]) expect(unknown).not.toContain(n);
  });

  test.each([
    ["hub", LOCAL_HUB_CHAT_FEATURES],
    ["sidebar", LOCAL_CHAT_FEATURES],
  ])("the %s's completed answer names its first tool, so the question can be saved as a test question", async (_, features) => {
    const s = services([() => toolCall("get_work_item", { id: 5 }), () => text("It is about pick up.")]);
    const chunks = await run(s, {}, { ...req, clientFeatures: [...features] });
    const turnTools = chunks.find((c) => c.type === "turn-tools");
    expect(turnTools).toEqual({ type: "turn-tools", firstTool: "get_work_item" });
    expect(chunks.indexOf(turnTools!)).toBeLessThan(chunks.findIndex((c) => c.type === "done"));
    // What the panel keeps on the question turn (ChatPanel: turn.tool = firstTool) is what the save reads.
    const history: CapturedTurn[] = [{ role: "user", content: "What is #5?", tool: turnTools!.firstTool }];
    expect(questionFromHistory(history, 0, 1)).toEqual({ question: "What is #5?", expectTool: "get_work_item", savedAt: 1 });
  });

  test("an answer that fails sends no turn-tools, so its question can't be saved", async () => {
    const s = services([() => new Response("down", { status: 500 })]);
    const chunks = await run(s);
    expect(chunks).toContainEqual(expect.objectContaining({ type: "error" }));
    expect(chunks.some((c) => c.type === "turn-tools")).toBe(false);
  });

  test("ask_user ends the turn with a question card", async () => {
    const card = { questions: [{ title: "Which sprint?", kind: "single", options: [{ label: "Sprint 1" }, { label: "Sprint 2" }] }] };
    const s = services([() => toolCall("ask_user", card)]);
    const chunks = await run(s);
    expect(chunks).toContainEqual(expect.objectContaining({ type: "question-card" }));
    expect(s.aiCalls()).toHaveLength(1);
  });

  test("Analytics is read from the organization's Analytics host with the user's token, and the token never reaches the AI", async () => {
    const s = services([() => toolCall("get_flow_metrics", {}), () => text("Steady")]);
    await run(s, {}, { ...req, messages: [{ role: "user", content: "What is our cycle time?" }] });
    const analytics = s.calls.filter((c) => c.url.startsWith("https://analytics.dev.azure.com/my-org/"));
    expect(analytics.length).toBeGreaterThan(0);
    expect(analytics.every((c) => c.auth === "Bearer ado-token")).toBe(true);
    expect(s.aiCalls().every((c) => !JSON.stringify(c).includes("ado-token"))).toBe(true);
  });

  test("Help me from the sidebar and the selected work items reach the model as untrusted data", async () => {
    const s = services([() => text("Hello")]);
    const insightsHelp = { check: "acceptance", workItemId: 5, title: "No acceptance criteria", detail: "Add some" };
    await run(s, {}, { ...req, clientFeatures: [...LOCAL_CHAT_FEATURES], insightsHelp, selectedItems: [{ id: 5, title: "Pick up" }, { id: 6, title: "Drop off" }] } as ChatRequest);
    const sent = JSON.stringify(sentBody(s.aiCalls()[0]!).messages);
    expect(sent).toContain("Drop off");
    expect(sent).toContain("No acceptance criteria");
  });

  test("the system prompt has the project context and no read-only rule, and the turn uses the connection's model", async () => {
    const s = services([() => text("Hello")]);
    await run(s);
    const body = sentBody(s.aiCalls()[0]!);
    expect(body.model).toBe("m1");
    const system = body.messages.find((m) => m.role === "system")!.content;
    expect(system).toContain("We say colour.");
    expect(system).not.toContain("no proposal tools are available");
  });

  test("a read tool runs, with its result marked as untrusted", async () => {
    const s = services([() => toolCall("get_work_item", { id: 5 }), () => text("It is Pick up")]);
    await run(s);
    expect(s.calls.some((c) => c.url.startsWith(ADO) && c.url.includes("/workitems/5"))).toBe(true);
    const second = JSON.stringify(sentBody(s.aiCalls()[1]!).messages);
    expect(second).toContain("Pick up");
    expect(second).toContain("UNTRUSTED AZURE DEVOPS CONTENT");
  });

  test("a tool outside the allowlist runs nothing and shows no card", async () => {
    const s = services([() => toolCall("propose_wiki_page", { title: "Notes", content: "x" }), () => text("I can't")]);
    const chunks = await run(s);
    expect(s.calls.filter((c) => !c.url.startsWith(AI) && c.url.includes("/wiki"))).toEqual([]);
    expect(chunks.some((c) => c.type.includes("wiki"))).toBe(false);
  });

  test("a field change becomes a card and nothing is written", async () => {
    const s = services([() => toolCall("propose_field_update", { id: 5, field: "System.Title", newValue: "Pick up the parcel" }), () => text("Here is the change.")]);
    const chunks = await run(s);
    expect(chunks).toContainEqual(expect.objectContaining({ type: "proposal", proposal: expect.objectContaining({ workItemId: 5, field: "System.Title", newValue: "Pick up the parcel" }) }));
    expect(writes(s).map((c) => `${c.method} ${c.url}`)).toEqual([]);
  });

  test("a new work item becomes a card and nothing is created", async () => {
    const s = services([() => toolCall("propose_create_work_item", { type: "Bug", title: "Login fails" }), () => text("Here is the bug.")]);
    const chunks = await run(s);
    expect(chunks).toContainEqual(expect.objectContaining({ type: "create-proposal", createProposal: expect.objectContaining({ type: "Bug", title: "Login fails" }) }));
    expect(writes(s).map((c) => `${c.method} ${c.url}`)).toEqual([]);
  });

  test("the ADO token only goes to Azure DevOps and the AI key only to the AI service", async () => {
    const s = services([() => toolCall("get_work_item", { id: 5 }), () => text("ok")]);
    await run(s);
    for (const c of s.calls) {
      if (c.url.startsWith(AI)) {
        expect(c.auth).toBe("Bearer ai-secret");
        expect(c.body).not.toContain("ado-token");
      } else {
        expect(c.url).toMatch(/^https:\/\/[a-z]*\.?dev\.azure\.com\/my-org\//);
        expect(c.auth).toBe("Bearer ado-token");
      }
    }
  });

  test("every call forbids redirects", async () => {
    const s = services([() => toolCall("get_work_item", { id: 5 }), () => text("ok")]);
    await run(s);
    expect(s.calls.length).toBeGreaterThan(1);
    for (const c of s.calls) expect(c.redirect).toBe("error");
  });

  test.each([
    [402, "ai-quota"],
    [429, "ai-overloaded"],
    [401, "ai-configuration"],
  ])("a provider %i gives one error chunk with the code", async (status, code) => {
    const s = services([() => new Response("{}", { status })]);
    const errors = (await run(s)).filter((c) => c.type === "error");
    expect(errors).toEqual([expect.objectContaining({ code })]);
  });

  test.each([
    ["shared", 401],
    ["shared", 403],
    ["personal", 401],
    ["personal", 403],
  ] as const)("a rejected %s key says which key (%i)", async (source, status) => {
    const s = services([() => new Response("{}", { status })]);
    const errors = (await run(s, { connection: { ...connection, source } })).filter((c) => c.type === "error");
    expect(errors).toEqual([expect.objectContaining({ code: "ai-configuration", message: CONNECTION.rejected[source][status] })]);
  });

  test("a project context that can't be read gives an error chunk, and no AI call", async () => {
    const s = services([]);
    const chunks = await run(s, { readProjectContext: () => Promise.reject(new Error("down")) });
    expect(chunks).toEqual([{ type: "error", message: CONNECTION.contextFailed }]);
    expect(s.calls).toEqual([]);
  });

  test("stopping ends the stream and aborts the running call", async () => {
    const stop = new AbortController();
    const s = services([
      () => {
        const encoder = new TextEncoder();
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(encoder.encode(line({ choices: [{ delta: { content: "Part" } }] })));
            },
          }),
        );
      },
    ]);
    const seen: SseChunk[] = [];
    for await (const c of localChatStream(req, deps(s, { signal: stop.signal }))) {
      seen.push(c);
      if (c.type === "delta") stop.abort();
    }
    expect(seen.at(-1)?.type).toBe("delta");
    expect(s.aiCalls()[0]!.signal?.aborted).toBe(true);
  });

  test("a claimed change gets one correction round", async () => {
    const s = services([() => text("I have updated the title."), () => text("Here is a proposal instead.")]);
    const chunks = await run(s);
    expect(s.aiCalls()).toHaveLength(2);
    expect(chunks.at(-1)).toEqual({ type: "done" });
    expect(writes(s).map((c) => `${c.method} ${c.url}`)).toEqual([]);
  });

  test("asking who I am gives the signed-in user", async () => {
    const s = services([() => toolCall("find_person", { query: "me" }), () => text("You are A User")]);
    await run(s, { user: { id: "user-id", displayName: "A User", uniqueName: "a@example.com" } });
    const second = JSON.stringify(sentBody(s.aiCalls()[1]!).messages);
    expect(second).toContain("a@example.com");
    expect(second).not.toContain("could not tell who you are");
  });

  test("find_person searches the organization's identities", async () => {
    const s = services([() => toolCall("find_person", { query: "Kim" }), () => text("Kim Berg")]);
    const fetchFn = (async (u: string, init?: RequestInit) =>
      u.includes("/_apis/identities")
        ? (s.calls.push({ url: u }), Response.json({ value: [{ id: "k1", providerDisplayName: "Kim Berg", properties: { Account: { $value: "kim@example.com" } } }] }))
        : s.fetchFn(u, init)) as unknown as typeof fetch;
    await run(s, { fetchFn, orgId: "identity-org" });
    expect(s.calls.some((c) => c.url.startsWith("https://vssps.dev.azure.com/my-org/_apis/identities"))).toBe(true);
    expect(JSON.stringify(sentBody(s.aiCalls()[1]!).messages)).toContain("kim@example.com");
  });

  test("turns share the page's people caches when no fetch is given", async () => {
    const identityCalls: string[] = [];
    const ai = [() => toolCall("find_person", { query: "Kim" }), () => text("no"), () => toolCall("find_person", { query: "Kim" }), () => text("no")];
    let next = 0;
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.startsWith(AI)) return ai[next++]!();
      if (u.includes("/_apis/identities")) {
        identityCalls.push(u);
        return new Response("{}", { status: 403 });
      }
      return Response.json({ value: [], workItems: [] });
    });
    try {
      const s = services([]);
      for (let i = 0; i < 2; i++) {
        for await (const _ of localChatStream(req, deps(s, { fetchFn: undefined, orgId: "shared-cache-org" }))) void _;
      }
      // The refused identity search is cached for the page, so the second turn makes no new call.
      expect(identityCalls).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("unknown ADO addresses give an error chunk, and no call", async () => {
    const s = services([]);
    const chunks = await run(s, { getAdoUrls: async () => null });
    expect(chunks.map((c) => c.type)).toEqual(["error"]);
    expect(s.calls).toEqual([]);
  });
});

describe("localChatStream: documentation and code (M5)", () => {
  const CODE_ON = { enabled: true, repos: "all" as const, pullRequests: true, files: true, diff: false };
  const names = (s: ReturnType<typeof services>) => sentBody(s.aiCalls()[0]!).tools!.map((t) => t.function.name);

  test("the code tools, their history, builds and pipelines follow the project's code settings", async () => {
    const s = services([() => text("Hello")]);
    await run(s, { readCodeSettings: async () => CODE_ON });
    expect(names(s)).toEqual(expect.arrayContaining(["search_code", "get_file", "list_pull_requests", "get_pull_request", "get_pull_request_threads", "search_commits", "list_builds", "get_build_log"]));
    // The changes in a pull request stay off until the admin turns them on.
    expect(names(s)).not.toContain("get_pull_request_diff");
    expect(names(s).every((n) => LOCAL_CHAT_TOOL_NAMES.has(n))).toBe(true);
  });

  test("a settings read error turns the sources and the code off (fail closed)", async () => {
    const s = services([() => text("Hello")]);
    const down = () => Promise.reject(new Error("down"));
    await run(s, { readCapabilities: down, readCodeSettings: down });
    for (const n of ["search_docs", "get_doc", "propose_wiki_page", "search_code", "list_builds"]) expect(names(s)).not.toContain(n);
    expect(s.aiCalls()).toHaveLength(1);
  });

  test("sources turned off in the settings offer no documentation tools", async () => {
    const s = services([() => text("Hello")]);
    await run(s, { readCapabilities: async () => ({ wiki: false, adoDocs: true, repoDocs: false }) });
    for (const n of ["search_docs", "get_doc", "list_doc_sources", "search_ado_docs"]) expect(names(s)).not.toContain(n);
  });

  test("a client without sources or code never has their settings read", async () => {
    const s = services([() => text("Hello")]);
    const readCapabilities = vi.fn(async () => DEFAULT_DOC_CAPABILITIES);
    const readCodeSettings = vi.fn(async () => CODE_ON);
    await run(s, { readCapabilities, readCodeSettings }, { ...req, clientFeatures: ["item-card"] });
    expect(readCapabilities).not.toHaveBeenCalled();
    expect(readCodeSettings).not.toHaveBeenCalled();
    expect(names(s)).not.toContain("search_docs");
  });

  test("search_docs reads the project's wiki with the user's token, never the AI key", async () => {
    const s = services([() => toolCall("search_docs", { query: "release process" }), () => text("Nothing found.")]);
    const chunks = await run(s);
    expect(chunks.at(-1)).toEqual({ type: "done" });
    const ado = s.calls.filter((c) => !c.url.startsWith(AI));
    const wiki = ado.find((c) => c.url.startsWith(`${ADO}/${req.projectId}/_apis/wiki/wikis`));
    expect(wiki?.auth).toBe("Bearer ado-token");
    expect(ado.every((c) => c.auth !== "Bearer ai-secret")).toBe(true);
    expect(s.aiCalls().every((c) => !c.body!.includes("ado-token"))).toBe(true);
  });

  test("list_builds reads the project's builds with the user's token", async () => {
    const s = services([() => toolCall("list_builds", {}), () => text("No builds.")]);
    await run(s, { readCodeSettings: async () => CODE_ON });
    const builds = s.calls.find((c) => c.url.startsWith(`${ADO}/${req.projectId}/_apis/build/builds?`));
    expect(builds?.auth).toBe("Bearer ado-token");
    expect(s.aiCalls().every((c) => !c.body!.includes("ado-token"))).toBe(true);
  });
});
