// @vitest-environment node
import { describe, expect, test } from "vitest";
import { DEFAULT_INSIGHTS_SETTINGS, type InsightsSettings } from "@boardmate/shared/src/insights";
import type { KeyConnection } from "../ai-connection/connection";
import { adoUrlsFor } from "@boardmate/shared/src/ai/engine/auth/ado-urls";
import { localAnalyzeInsights, localInsightsRules, type LocalInsightsDeps } from "./local-insights";

const AI = "https://openrouter.ai/api/v1";
const PROJECT = "11111111-2222-3333-4444-555555555555";
const connection: KeyConnection = { source: "personal", provider: "openrouter", model: "m1", apiKey: "ai-secret", baseUrl: AI, auth: "bearer" };

const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const sse = (body: string) => new Response(body, { headers: { "content-type": "text/event-stream" } });
const answer = (t: string) => sse(`${line({ choices: [{ delta: { content: t } }] })}${line({ choices: [{ delta: {}, finish_reason: "stop" }] })}data: [DONE]\n\n`);
const AI_REPORT = JSON.stringify({ results: [{ check: "vague-words", status: "gap", title: 'Vague: "fast"', detail: "Give a time." }], decisions: [], questions: [] });

interface Call {
  url: string;
  auth?: string;
  redirect?: string;
  body?: string;
}

/** Azure DevOps with User Story 7 in the project (a description, no acceptance criteria) and the AI service. */
function services(opts: { ai?: () => Response; inProject?: boolean } = {}) {
  const calls: Call[] = [];
  const fetchFn = (async (u: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url: u, auth: headers.Authorization, redirect: init.redirect as string, body: init.body as string });
    if (u.startsWith(AI)) return (opts.ai ?? (() => answer(AI_REPORT)))();
    if (u.includes("/wiql")) return Response.json({ workItems: opts.inProject === false ? [] : [{ id: 7 }] });
    if (u.includes("/_apis/wit/workitems/7")) {
      return Response.json({
        id: 7,
        rev: 3,
        fields: {
          "System.WorkItemType": "User Story",
          "System.Title": "Fast login",
          "System.State": "New",
          "System.Description": "<p>Login should be fast</p>",
          "System.IterationPath": "Proj\\Sprint 1",
          "System.AssignedTo": { displayName: "Ada" },
        },
        relations: [],
      });
    }
    if (u.includes("/comments")) return Response.json({ comments: [{ id: 501, text: "<p>Use SSO</p>", createdDate: "2026-12-01T10:00:00Z", createdBy: { displayName: "Bo" } }] });
    return Response.json({ value: [] });
  }) as unknown as typeof fetch;
  return { calls, fetchFn, aiCalls: () => calls.filter((c) => c.url.startsWith(AI)) };
}

const settings = (over: Partial<InsightsSettings> = {}): InsightsSettings => ({ ...DEFAULT_INSIGHTS_SETTINGS, ...over });

const deps = (s: ReturnType<typeof services>, over: Partial<LocalInsightsDeps> = {}): LocalInsightsDeps => ({
  session: { orgName: "my-org", orgId: "org-id", user: { id: "user-id" } },
  getToken: async () => "ado-token",
  getAdoUrls: async () => adoUrlsFor("my-org"),
  extensionId: "boardmate",
  readSettings: async () => settings(),
  readFieldRoles: async () => null,
  readProjectContext: async () => "We say colour.",
  fetchFn: s.fetchFn,
  ...over,
});

describe("localInsightsRules", () => {
  test("gives the revision and the rule checks without calling the AI", async () => {
    const s = services();
    const r = await localInsightsRules(PROJECT, 7, deps(s));
    expect(r?.rev).toBe(3);
    expect(r?.results.length).toBeGreaterThan(0);
    expect(r?.results.every((x) => x.check !== "vague-words")).toBe(true);
    expect(s.aiCalls()).toHaveLength(0);
  });

  test("a work item outside the project, Insights off or an invalid id gives null", async () => {
    expect(await localInsightsRules(PROJECT, 7, deps(services({ inProject: false })))).toBeNull();
    expect(await localInsightsRules(PROJECT, 7, deps(services(), { readSettings: async () => settings({ enabled: false }) }))).toBeNull();
    expect(await localInsightsRules(PROJECT, 0, deps(services()))).toBeNull();
  });

  test("unknown ADO addresses give null and call nothing", async () => {
    const s = services();
    expect(await localInsightsRules(PROJECT, 7, deps(s, { getAdoUrls: async () => null }))).toBeNull();
    expect(s.calls).toHaveLength(0);
  });
});

describe("localAnalyzeInsights", () => {
  test("adds the AI's results to the rule checks and scores them, with no server call", async () => {
    const s = services();
    const r = await localAnalyzeInsights(PROJECT, 7, { ...deps(s), connection });
    expect(r.rev).toBe(3);
    expect(r.results).toContainEqual(expect.objectContaining({ check: "vague-words", status: "gap" }));
    expect(typeof r.score).toBe("number");
    expect(s.calls.some((c) => c.url.includes("/ai/insights"))).toBe(false);
    const sent = JSON.parse(s.aiCalls()[0]!.body!) as { model: string; messages: { content: string }[] };
    expect(sent.model).toBe("m1");
    expect(sent.messages.map((m) => m.content).join("\n")).toContain("Use SSO");
  });

  test("the ADO token only goes to Azure DevOps, the AI key only to the AI service, and no call follows a redirect", async () => {
    const s = services();
    await localAnalyzeInsights(PROJECT, 7, { ...deps(s), connection });
    for (const c of s.calls) {
      expect(c.redirect).toBe("error");
      expect(c.auth).toBe(c.url.startsWith(AI) ? "Bearer ai-secret" : "Bearer ado-token");
    }
  });

  test("no AI checks turned on: only the rule checks, no model request", async () => {
    const s = services();
    const r = await localAnalyzeInsights(PROJECT, 7, { ...deps(s, { readSettings: async () => settings({ checks: ["description", "acceptance"] }) }), connection });
    expect(r.results.every((x) => x.check === "description" || x.check === "acceptance")).toBe(true);
    expect(s.aiCalls()).toHaveLength(0);
  });

  test("the project's rules are read only when that check is on", async () => {
    let reads = 0;
    const s = services();
    await localAnalyzeInsights(PROJECT, 7, { ...deps(s, { readProjectContext: async () => (reads++, "x") }), connection });
    expect(reads).toBe(0);
    await localAnalyzeInsights(PROJECT, 7, {
      ...deps(s, { readProjectContext: async () => (reads++, "x"), readSettings: async () => settings({ checks: [...DEFAULT_INSIGHTS_SETTINGS.checks, "project-rules"] }) }),
      connection,
    });
    expect(reads).toBe(1);
  });

  test("refusals throw the engine's messages and call no AI", async () => {
    const off = services();
    await expect(localAnalyzeInsights(PROJECT, 7, { ...deps(off, { readSettings: async () => settings({ enabled: false }) }), connection })).rejects.toThrow(
      "Insights is turned off for this project",
    );
    const outside = services({ inProject: false });
    await expect(localAnalyzeInsights(PROJECT, 7, { ...deps(outside), connection })).rejects.toThrow("the work item is not in the project");
    const notType = services();
    await expect(localAnalyzeInsights(PROJECT, 7, { ...deps(notType, { readSettings: async () => settings({ types: ["Bug"] }) }), connection })).rejects.toThrow(
      "Insights does not apply to this work item type",
    );
    expect([...off.aiCalls(), ...outside.aiCalls(), ...notType.aiCalls()]).toHaveLength(0);
  });

  test("a refusal reads in the page's language", async () => {
    globalThis.__bmStrings = { engine: { "engine.notResponding": "Svarar inte (sv)", "engine.pairNotConfigured": "Typparet saknas (sv)", "engine.createForbidden": "Ingen behörighet (sv)", "engine.insightsOff": "Avstängt (sv)" } };
    try {
      const off = services();
      await expect(localAnalyzeInsights(PROJECT, 7, { ...deps(off, { readSettings: async () => settings({ enabled: false }) }), connection })).rejects.toThrow("Avstängt (sv)");
    } finally {
      globalThis.__bmStrings = undefined;
    }
  });

  test("an answer that can't be parsed asks to try again in the page's language", async () => {
    globalThis.__bmStrings = { engine: { "unreadable.insights": "Försök igen (sv)" } };
    try {
      const s = services({ ai: () => answer("not json") });
      await expect(localAnalyzeInsights(PROJECT, 7, { ...deps(s), connection })).rejects.toThrow("Försök igen (sv)");
    } finally {
      globalThis.__bmStrings = undefined;
    }
  });

  test("an answer that can't be parsed asks to try again", async () => {
    const s = services({ ai: () => answer("not json") });
    await expect(localAnalyzeInsights(PROJECT, 7, { ...deps(s), connection })).rejects.toThrow("The AI response could not be parsed, try again");
  });

  test("the AI service refusing the key throws with a code", async () => {
    const s = services({ ai: () => new Response("{}", { status: 401 }) });
    const err = await localAnalyzeInsights(PROJECT, 7, { ...deps(s), connection }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as { code?: unknown }).code).toBe("ai-configuration");
  });
});
