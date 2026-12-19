// @vitest-environment node
import { describe, expect, test } from "vitest";
import type { GenerateChildrenRequest, SseChunk } from "@boardmate/shared";
import type { KeyConnection } from "../ai-connection/connection";
import { adoUrlsFor } from "@boardmate/shared/src/ai/engine/auth/ado-urls";
import { ADO_NOT_RESPONDING } from "@boardmate/shared/src/ai/engine/ado-fetch";
import { localChildTypePairs, localCreateChildren, localGenerateStream, type LocalBreakdownDeps } from "./local-breakdown";

const AI = "https://openrouter.ai/api/v1";
const ADO = "https://dev.azure.com/my-org";
const PROJECT = "11111111-2222-3333-4444-555555555555";
const connection: KeyConnection = { source: "personal", provider: "openrouter", model: "m1", apiKey: "ai-secret", baseUrl: AI, auth: "bearer" };

const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const sse = (body: string) => new Response(body, { headers: { "content-type": "text/event-stream" } });
const answer = (t: string) => sse(`${line({ choices: [{ delta: { content: t } }] })}${line({ choices: [{ delta: {}, finish_reason: "stop" }] })}data: [DONE]\n\n`);
const SUGGESTIONS = JSON.stringify([{ title: "Write the login form", description: "The form" }]);

interface Call {
  url: string;
  method: string;
  auth?: string;
  redirect?: string;
  body?: string;
}

/** Azure DevOps with User Story 7 (child: Task 8) whose backlog gives the pair User Story → Task, and the AI service. */
function services(opts: { ai?: () => Response; parentType?: string; created?: () => Response } = {}) {
  const calls: Call[] = [];
  let nextId = 100;
  const fetchFn = (async (u: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url: u, method: init.method ?? "GET", auth: headers.Authorization, redirect: init.redirect as string, body: init.body as string });
    if (u.startsWith(AI)) return (opts.ai ?? (() => answer(SUGGESTIONS)))();
    if (u.includes("/wiql")) return Response.json({ workItems: [{ id: 7 }, { id: 8 }] });
    if (u.includes("/_apis/work/backlogconfiguration")) {
      return Response.json({
        portfolioBacklogs: [],
        requirementBacklog: { id: "Microsoft.RequirementCategory", name: "Stories", workItemTypes: [{ name: "User Story" }] },
        taskBacklog: { id: "Microsoft.TaskCategory", name: "Tasks", workItemTypes: [{ name: "Task" }] },
      });
    }
    if (u.includes("/_apis/wit/workitemtypecategories")) {
      return Response.json({
        value: [
          { referenceName: "Microsoft.RequirementCategory", workItemTypes: [{ name: "User Story" }] },
          { referenceName: "Microsoft.TaskCategory", workItemTypes: [{ name: "Task" }] },
        ],
      });
    }
    if (u.includes("/workitemtypes/Task/fields")) return Response.json({ value: [{ referenceName: "System.Title" }, { referenceName: "System.Description" }] });
    if (u.includes("/_apis/wit/workitems/$Task")) return opts.created ? opts.created() : Response.json({ id: nextId++ });
    if (u.includes("/_apis/wit/workitems/7")) {
      return Response.json({
        id: 7,
        fields: {
          "System.TeamProject": "Proj",
          "System.WorkItemType": opts.parentType ?? "User Story",
          "System.Title": "Login",
          "System.Description": "<p>Users log in</p>",
          "System.AreaPath": "Proj\\Web",
          "System.IterationPath": "Proj\\Sprint 1",
        },
        relations: [{ rel: "System.LinkTypes.Hierarchy-Forward", url: `${ADO}/_apis/wit/workItems/8` }],
      });
    }
    if (u.includes("/workitemsbatch")) return Response.json({ value: [{ id: 8, fields: { "System.Title": "Old task", "System.WorkItemType": "Task", "System.State": "New" } }] });
    if (u.includes("/_apis/projects/")) return Response.json({ id: PROJECT, name: "Proj" });
    return Response.json({ value: [] });
  }) as unknown as typeof fetch;
  return { calls, fetchFn, aiCalls: () => calls.filter((c) => c.url.startsWith(AI)) };
}

const deps = (s: ReturnType<typeof services>, over: Partial<LocalBreakdownDeps> = {}): LocalBreakdownDeps => ({
  session: { orgName: "my-org", orgId: "org-id", user: { id: "user-id" } },
  getToken: async () => "ado-token",
  getAdoUrls: async () => adoUrlsFor("my-org"),
  extensionId: "boardmate",
  readGeneratorDoc: async () => undefined,
  readFieldRoles: async () => null,
  fetchFn: s.fetchFn,
  ...over,
});

const req: GenerateChildrenRequest = { projectId: PROJECT, parentId: 7, parentType: "User Story", childType: "Task", focus: "" };

const generate = async (s: ReturnType<typeof services>, r: GenerateChildrenRequest = req, over: Partial<LocalBreakdownDeps> = {}, signal = new AbortController().signal) => {
  const chunks: SseChunk[] = [];
  for await (const c of localGenerateStream(r, { ...deps(s, over), connection, signal })) chunks.push(c);
  return chunks;
};

describe("localChildTypePairs", () => {
  test("no saved pairs: every discovered pair is enabled", async () => {
    const s = services();
    const r = await localChildTypePairs(PROJECT, deps(s));
    expect(r.discovered).toContainEqual(expect.objectContaining({ parentType: "User Story", childType: "Task" }));
    expect(r.enabled).toEqual(r.discovered);
    expect(r.standardTemplates).toBe(true);
  });

  test("a saved empty list stays empty", async () => {
    const s = services();
    const r = await localChildTypePairs(PROJECT, deps(s, { readGeneratorDoc: async () => ({ pairs: [] }) }));
    expect(r.enabled).toEqual([]);
  });
});

describe("localGenerateStream", () => {
  test("streams the existing children, a status and the parsed suggestions, with no server call", async () => {
    const s = services();
    const chunks = await generate(s);
    expect(chunks.map((c) => c.type)).toEqual(["existing", "status", "suggestions", "done"]);
    expect(chunks[2]).toEqual({ type: "suggestions", suggestions: [expect.objectContaining({ title: "Write the login form" })] });
    expect(s.calls.some((c) => c.url.includes("generate-children"))).toBe(false);
    const sent = JSON.parse(s.aiCalls()[0]!.body!) as { model: string; messages: { content: string }[] };
    expect(sent.model).toBe("m1");
    expect(sent.messages[1]!.content).toContain("Login");
  });

  test("the ADO token only goes to Azure DevOps, the AI key only to the AI service, and no call follows a redirect", async () => {
    const s = services();
    await generate(s);
    for (const c of s.calls) {
      expect(c.redirect).toBe("error");
      expect(c.auth).toBe(c.url.startsWith(AI) ? "Bearer ai-secret" : "Bearer ado-token");
    }
  });

  test("the engine's refusals read in the page's language", async () => {
    globalThis.__bmStrings = { engine: { "engine.notResponding": "Svarar inte (sv)", "engine.pairNotConfigured": "Typparet saknas (sv)", "engine.createForbidden": "Ingen behörighet (sv)", "engine.insightsOff": "Avstängt (sv)" } };
    try {
      expect(await generate(services(), req, { readGeneratorDoc: async () => ({ pairs: [] }) })).toEqual([{ type: "error", message: "Typparet saknas (sv)" }]);
      expect(await generate(services(), req, { getAdoUrls: async () => null })).toEqual([{ type: "error", message: "Svarar inte (sv)" }]);
    } finally {
      globalThis.__bmStrings = undefined;
    }
  });

  test("a pair that is not enabled is refused before the model is called", async () => {
    const s = services();
    const chunks = await generate(s, req, { readGeneratorDoc: async () => ({ pairs: [] }) });
    expect(chunks).toEqual([{ type: "error", message: "the type pair is not configured for the project" }]);
    expect(s.aiCalls()).toHaveLength(0);
  });

  test("the parent's actual type decides, not the request's", async () => {
    const s = services({ parentType: "Bug" });
    const chunks = await generate(s);
    expect(chunks).toEqual([{ type: "error", message: "the parent's actual type does not match the given type" }]);
    expect(s.aiCalls()).toHaveLength(0);
  });

  test("an invalid request yields an error and calls nothing", async () => {
    const s = services();
    const chunks = await generate(s, { ...req, parentId: -1 });
    expect(chunks).toEqual([{ type: "error", message: "invalid request" }]);
    expect(s.calls).toHaveLength(0);
  });

  test("unknown ADO addresses yield the not-responding error and call nothing", async () => {
    const s = services();
    const chunks = await generate(s, req, { getAdoUrls: async () => null });
    expect(chunks).toEqual([{ type: "error", message: ADO_NOT_RESPONDING }]);
    expect(s.calls).toHaveLength(0);
  });

  test("an answer that can't be parsed asks to try again", async () => {
    const s = services({ ai: () => answer("not json") });
    const chunks = await generate(s);
    expect(chunks.at(-1)).toEqual({ type: "error", message: "The AI's answer couldn't be read, so nothing was suggested. Try again." });
  });

  test("the AI service refusing the key gives the key's own message", async () => {
    const s = services({ ai: () => new Response("{}", { status: 401 }) });
    const chunks = await generate(s);
    const last = chunks.at(-1)!;
    expect(last.type).toBe("error");
    expect(s.aiCalls()).toHaveLength(1);
  });

  test("an aborted run yields nothing after the abort", async () => {
    const s = services();
    const ctl = new AbortController();
    ctl.abort();
    const chunks = await generate(s, req, {}, ctl.signal);
    expect(chunks.filter((c) => c.type === "suggestions")).toEqual([]);
  });
});

describe("localCreateChildren", () => {
  const items = [
    { title: "One", description: "**First**" },
    { title: "Two", description: "Second" },
  ];

  test("creates each item under the parent in the parent's area and sprint", async () => {
    const s = services();
    const r = await localCreateChildren({ projectId: PROJECT, parentId: 7, parentType: "User Story", childType: "Task", items }, deps(s));
    expect(r.results).toEqual([
      { title: "One", status: "created", id: 100 },
      { title: "Two", status: "created", id: 101 },
    ]);
    const posts = s.calls.filter((c) => c.method === "POST" && c.url.includes("$Task"));
    expect(posts).toHaveLength(2);
    const patch = JSON.parse(posts[0]!.body!) as { path: string; value: unknown }[];
    expect(patch).toContainEqual({ op: "add", path: "/fields/System.AreaPath", value: "Proj\\Web" });
    expect(patch).toContainEqual(expect.objectContaining({ path: "/relations/-" }));
    for (const c of s.calls) {
      expect(c.redirect).toBe("error");
      expect(c.auth).toBe("Bearer ado-token");
    }
  });

  test("the project's 'inherit area and sprint' off: the paths are not set", async () => {
    const s = services();
    await localCreateChildren(
      { projectId: PROJECT, parentId: 7, parentType: "User Story", childType: "Task", items: [items[0]!] },
      deps(s, { readGeneratorDoc: async () => ({ inheritPaths: false }) }),
    );
    const post = s.calls.find((c) => c.url.includes("$Task"))!;
    expect(post.body).not.toContain("AreaPath");
  });

  test("a refused item gets its own failure; the others are still created", async () => {
    let n = 0;
    const s = services({ created: () => (n++ === 0 ? Response.json({ message: "TF401320: Rule error" }, { status: 400 }) : Response.json({ id: 5 })) });
    const r = await localCreateChildren({ projectId: PROJECT, parentId: 7, parentType: "User Story", childType: "Task", items }, deps(s));
    expect(r.results[0]).toMatchObject({ title: "One", status: "failed" });
    expect(r.results[1]).toEqual({ title: "Two", status: "created", id: 5 });
  });

  test("a wrong parent type throws with the engine's message and creates nothing", async () => {
    const s = services({ parentType: "Bug" });
    await expect(localCreateChildren({ projectId: PROJECT, parentId: 7, parentType: "User Story", childType: "Task", items }, deps(s))).rejects.toThrow(
      "the parent's actual type does not match the given type",
    );
    expect(s.calls.some((c) => c.url.includes("$Task"))).toBe(false);
  });
});
