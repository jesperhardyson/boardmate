// @vitest-environment node
import { describe, expect, test } from "vitest";
import { ADO_NOT_RESPONDING } from "@boardmate/shared/src/ai/engine/ado-fetch";
import type { CreateWorkItemRequest } from "@boardmate/shared";
import { adoUrlsFor } from "@boardmate/shared/src/ai/engine/auth/ado-urls";
import { localChatStream } from "./local-chat";
import { localCreateWorkItem, localProjectPaths, type LocalWritesDeps } from "./local-writes";

/** What the cards check (CardStack, CreateBatchCard, the plan card). */
const isMaybeCreated = (e: unknown) => (e as { uncertain?: unknown } | null)?.uncertain === true;

const ADO = "https://dev.azure.com/my-org";
const PROJECT = "11111111-2222-3333-4444-555555555555";

interface Call {
  url: string;
  method?: string;
  auth?: string;
  redirect?: string;
  body?: string;
}

interface Fake {
  /** The parent check's ids in the project. */
  inProject?: number[];
  create?: () => Response;
  /** The parent check's answer instead of the ids. */
  wiql?: () => Response;
  types?: string[];
  iterations?: string[];
}

function ado(f: Fake = {}) {
  const calls: Call[] = [];
  const fetchFn = (async (u: string, init: RequestInit = {}) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url: u, method: init.method, auth: headers.Authorization, redirect: init.redirect as string, body: init.body as string });
    if (u.includes("/_apis/wit/workitemtypes?")) return Response.json({ value: (f.types ?? ["Bug", "User Story"]).map((name) => ({ name, color: "cc293d", states: [] })) });
    if (u.includes("/_apis/wit/wiql") && f.wiql) return f.wiql();
    if (u.includes("/_apis/wit/wiql")) return Response.json({ workItems: (f.inProject ?? []).map((id) => ({ id })) });
    if (u.includes("/_apis/wit/workitemtypes/")) return Response.json({ value: [{ referenceName: "System.Description" }, { referenceName: "Microsoft.VSTS.Common.AcceptanceCriteria" }] });
    // ADO's tree: paths as \Project\Iteration\Sprint 1.
    if (u.includes("/classificationnodes/iterations")) {
      return Response.json({ path: "\\Proj\\Iteration", children: (f.iterations ?? ["Sprint 1"]).map((name) => ({ path: `\\Proj\\Iteration\\${name}` })) });
    }
    if (u.includes("/classificationnodes/areas")) return Response.json({ path: "\\Proj\\Area", children: [{ path: "\\Proj\\Area\\Web" }] });
    if (u.includes("/teamsettings/iterations")) return Response.json({ value: [{ path: "Proj\\Sprint 1", attributes: { startDate: "2026-12-01T00:00:00Z", finishDate: "2026-12-31T00:00:00Z" } }] });
    if (u.includes("/_apis/wit/workitems/$")) {
      return f.create ? f.create() : Response.json({ id: 42, fields: { "System.Title": "Login fails", "System.WorkItemType": "Bug", "System.State": "New" } });
    }
    return Response.json({ value: [] });
  }) as unknown as typeof fetch;
  return { calls, fetchFn, creates: () => calls.filter((c) => c.url.includes("/_apis/wit/workitems/$")) };
}

let orgSeq = 0;
const deps = (fetchFn: typeof fetch, over: Partial<LocalWritesDeps> = {}): LocalWritesDeps => ({
  getToken: async () => "ado-token",
  getAdoUrls: async () => adoUrlsFor("my-org"),
  orgName: "my-org",
  // A new org per test: the page's caches key on it.
  orgId: `org-${++orgSeq}`,
  userId: "user-id",
  readFieldRoles: async () => null,
  fetchFn,
  ...over,
});

const req = (over: Partial<CreateWorkItemRequest> = {}): CreateWorkItemRequest => ({ projectId: PROJECT, type: "bug", title: "Login fails", ...over });

describe("localCreateWorkItem", () => {
  test("creates the work item with ADO's type name and returns it", async () => {
    const f = ado();
    expect(await localCreateWorkItem(req(), deps(f.fetchFn))).toEqual({ id: 42, title: "Login fails", type: "Bug", state: "New" });
    const [create] = f.creates();
    expect(create!.url).toBe(`${ADO}/${PROJECT}/_apis/wit/workitems/$Bug?api-version=7.0`);
    expect(create!.method).toBe("POST");
    expect(JSON.parse(create!.body!)).toContainEqual({ op: "add", path: "/fields/System.Title", value: "Login fails" });
  });

  test("the ADO token only goes to Azure DevOps, and every call forbids redirects", async () => {
    const f = ado({ inProject: [7] });
    await localCreateWorkItem(req({ parentId: 7, description: "Steps" }), deps(f.fetchFn));
    expect(f.calls.length).toBeGreaterThan(1);
    for (const c of f.calls) {
      expect(c.url.startsWith(`${ADO}/`)).toBe(true);
      expect(c.auth).toBe("Bearer ado-token");
      expect(c.redirect).toBe("error");
    }
  });

  test("a type that isn't in the project creates nothing", async () => {
    const f = ado();
    await expect(localCreateWorkItem(req({ type: "Epic" }), deps(f.fetchFn))).rejects.toThrow('the type "Epic" is not in the project');
    expect(f.creates()).toEqual([]);
  });

  test("a parent in another project creates nothing", async () => {
    const f = ado({ inProject: [] });
    await expect(localCreateWorkItem(req({ parentId: 99 }), deps(f.fetchFn))).rejects.toThrow("The parent #99 was not found in this project");
    expect(f.creates()).toEqual([]);
  });

  test("a parent in the project is linked", async () => {
    const f = ado({ inProject: [7] });
    await localCreateWorkItem(req({ parentId: 7 }), deps(f.fetchFn));
    expect(JSON.parse(f.creates()[0]!.body!)).toContainEqual({
      op: "add",
      path: "/relations/-",
      value: { rel: "System.LinkTypes.Hierarchy-Reverse", url: `${ADO}/${PROJECT}/_apis/wit/workitems/7` },
    });
  });

  test("an iteration that isn't in the project creates nothing, and one in it gets ADO's casing", async () => {
    const f = ado({ iterations: ["Sprint 1"] });
    await expect(localCreateWorkItem(req({ iterationPath: "Proj\\Sprint 9" }), deps(f.fetchFn))).rejects.toThrow('The iteration "Proj\\Sprint 9" is not in the project');
    expect(f.creates()).toEqual([]);
    await localCreateWorkItem(req({ iterationPath: "proj\\sprint 1" }), deps(f.fetchFn));
    expect(JSON.parse(f.creates()[0]!.body!)).toContainEqual({ op: "add", path: "/fields/System.IterationPath", value: "Proj\\Sprint 1" });
  });

  test("an invalid suggestion is refused before any call", async () => {
    const f = ado();
    await expect(localCreateWorkItem(req({ title: " " }), deps(f.fetchFn))).rejects.toThrow("title is required");
    expect(f.calls).toEqual([]);
  });

  test("unknown ADO addresses create nothing, and make no call", async () => {
    const f = ado();
    await expect(localCreateWorkItem(req(), deps(f.fetchFn, { getAdoUrls: async () => null }))).rejects.toThrow(ADO_NOT_RESPONDING);
    expect(f.calls).toEqual([]);
  });

  test("a network error while creating may have created it: the user is told to check first", async () => {
    const f = ado({
      create: () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const error = await localCreateWorkItem(req(), deps(f.fetchFn)).catch((e: unknown) => e);
    expect(isMaybeCreated(error)).toBe(true);
  });

  test("ADO's 5xx may have created it too, but its throttling did not", async () => {
    const down = ado({ create: () => new Response("", { status: 500 }) });
    expect(isMaybeCreated(await localCreateWorkItem(req(), deps(down.fetchFn)).catch((e: unknown) => e))).toBe(true);
    const throttled = ado({ create: () => new Response("", { status: 429 }) });
    const error = await localCreateWorkItem(req(), deps(throttled.fetchFn)).catch((e: unknown) => e);
    expect(isMaybeCreated(error)).toBe(false);
    expect((error as Error).message).toContain("nothing was created");
  });

  test("the parent check failing (before any create) is not 'may have been created'", async () => {
    for (const wiql of [
      () => new Response("", { status: 500 }),
      () => {
        throw new TypeError("Failed to fetch");
      },
    ]) {
      const f = ado({ wiql });
      const error = await localCreateWorkItem(req({ parentId: 7 }), deps(f.fetchFn)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(isMaybeCreated(error)).toBe(false);
      expect((error as Error).message).toBe(ADO_NOT_RESPONDING);
      expect(f.creates()).toEqual([]);
    }
  });

  test("a 2xx answer that can't be read may have created it", async () => {
    const f = ado({ create: () => new Response("not json", { status: 200 }) });
    expect(isMaybeCreated(await localCreateWorkItem(req(), deps(f.fetchFn)).catch((e: unknown) => e))).toBe(true);
  });

  test("a refused create reads in the page's language", async () => {
    globalThis.__bmStrings = { engine: { "engine.notResponding": "Svarar inte (sv)", "engine.pairNotConfigured": "Typparet saknas (sv)", "engine.createForbidden": "Ingen behörighet (sv)", "engine.insightsOff": "Avstängt (sv)" } };
    try {
      const f = ado({ create: () => new Response("", { status: 403 }) });
      await expect(localCreateWorkItem(req(), deps(f.fetchFn))).rejects.toThrow("Ingen behörighet (sv)");
      await expect(localCreateWorkItem(req(), deps(f.fetchFn, { getAdoUrls: async () => null }))).rejects.toThrow("Svarar inte (sv)");
    } finally {
      globalThis.__bmStrings = undefined;
    }
  });

  test("no permission says so", async () => {
    const f = ado({ create: () => new Response("", { status: 403 }) });
    await expect(localCreateWorkItem(req(), deps(f.fetchFn))).rejects.toThrow("you do not have permission to create work items");
  });
});

describe("localProjectPaths", () => {
  test("gives the iterations with the default team's sprint", async () => {
    const f = ado({ iterations: ["Sprint 1", "Sprint 2"] });
    const r = await localProjectPaths(PROJECT, "iteration", deps(f.fetchFn));
    expect(r?.paths).toEqual(expect.arrayContaining(["Proj\\Sprint 1", "Proj\\Sprint 2"]));
    expect(r?.current).toBe("Proj\\Sprint 1");
  });

  test("areas have no sprint", async () => {
    const f = ado();
    expect(await localProjectPaths(PROJECT, "area", deps(f.fetchFn))).toEqual({ paths: expect.arrayContaining(["Proj\\Web"]) });
  });

  test("paths that can't be read give free text (null)", async () => {
    const fetchFn = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    expect(await localProjectPaths(PROJECT, "area", deps(fetchFn))).toBeNull();
  });

  test("unknown ADO addresses give free text (null), and make no call", async () => {
    const f = ado();
    expect(await localProjectPaths(PROJECT, "area", deps(f.fetchFn, { getAdoUrls: async () => null }))).toBeNull();
    expect(f.calls).toEqual([]);
  });

  test("a chat turn after a new iteration makes the pickers read the paths again", async () => {
    const f = ado();
    const d = deps(f.fetchFn);
    const reads = () => f.calls.filter((c) => c.url.includes("/classificationnodes/iterations")).length;
    await localProjectPaths(PROJECT, "iteration", d);
    await localProjectPaths(PROJECT, "iteration", d);
    expect(reads()).toBe(1);
    const stop = new AbortController();
    stop.abort(); // the turn only needs to start: the paths are cleared before any AI call
    const turn = localChatStream(
      { projectId: PROJECT, messages: [{ role: "user", content: "Hi" }], invalidatePaths: true },
      {
        connection: { source: "personal", provider: "openrouter", model: "m", apiKey: "k", baseUrl: "https://openrouter.ai/api/v1", auth: "bearer" },
        getToken: d.getToken,
        getAdoUrls: d.getAdoUrls,
        orgName: d.orgName,
        orgId: d.orgId,
        user: { id: d.userId },
        readProjectContext: async () => "",
        readFieldRoles: d.readFieldRoles,
        readCapabilities: async () => ({ wiki: false, adoDocs: false, repoDocs: false }),
        readCodeSettings: async () => ({ enabled: false, repos: "all", pullRequests: false, files: false, diff: false }),
        signal: stop.signal,
        fetchFn: f.fetchFn,
      },
    );
    for await (const _ of turn) void _;
    await localProjectPaths(PROJECT, "iteration", d);
    expect(reads()).toBe(2);
  });
});
