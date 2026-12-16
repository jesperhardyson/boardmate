// @vitest-environment node
import { describe, expect, test } from "vitest";
import { adoUrlsFor } from "@boardmate/shared/src/ai/engine/auth/ado-urls";
import { localCodeRepos, localDocSourcesFound, localDocSourcesStatus, localWikiPages, type LocalSourcesDeps } from "./local-sources";

const PROJECT = "11111111-2222-3333-4444-555555555555";
const ADO = `https://dev.azure.com/my-org/${PROJECT}/_apis`;
const SEARCH = `https://almsearch.dev.azure.com/my-org/${PROJECT}/_apis`;

interface Call {
  url: string;
  auth?: string;
  redirect?: string;
}

/** Azure DevOps with one project wiki and one repo; `answer` overrides a URL's response. */
function fake(answer: (url: string) => Response | undefined = () => undefined) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, auth: (init.headers as Record<string, string> | undefined)?.Authorization, redirect: init.redirect as string });
    const own = answer(url);
    if (own) return own;
    if (url.startsWith(`${ADO}/wiki/wikis?`)) return Response.json({ value: [{ id: "w1", name: "Proj.wiki", type: "projectWiki", projectId: PROJECT }] });
    if (url.startsWith(`${ADO}/git/repositories`)) return Response.json({ value: [{ id: "r1", name: "app", defaultBranch: "refs/heads/main", project: { id: PROJECT } }] });
    return new Response("", { status: 404 });
  }) as unknown as typeof fetch;
  const deps: LocalSourcesDeps = { getToken: async () => "ado-token", getAdoUrls: async () => adoUrlsFor("my-org"), org: { id: "org-id", name: "my-org" }, user: { id: "user-id" }, fetchFn };
  return { calls, deps };
}

/** Every call goes to the organization's Azure DevOps hosts with the user's token and never follows a redirect. */
function onlyAdo(calls: Call[]) {
  expect(calls.length).toBeGreaterThan(0);
  for (const c of calls) {
    expect(c.url.startsWith(ADO) || c.url.startsWith(SEARCH)).toBe(true);
    expect(c.auth).toBe("Bearer ado-token");
    expect(c.redirect).toBe("error");
  }
}

describe("the settings' sources in the browser", () => {
  test("status: the wiki without Search is basic search; the Azure DevOps help is unavailable", async () => {
    const { calls, deps } = fake();
    expect(await localDocSourcesStatus(PROJECT, deps)).toEqual({ wiki: "basic-search", repoDocs: "basic-search", adoDocs: "unavailable" });
    onlyAdo(calls);
    expect(calls.some((c) => c.url.startsWith(`${SEARCH}/search/wikisearchresults`))).toBe(true);
  });

  test("status: a list the user may not read is pending approval", async () => {
    const { deps } = fake((url) => (url.startsWith(`${ADO}/wiki/wikis?`) ? new Response("", { status: 401 }) : undefined));
    expect((await localDocSourcesStatus(PROJECT, deps)).wiki).toBe("pending-approval");
  });

  test("found: names and counts of the wikis and repos", async () => {
    const { calls, deps } = fake();
    const found = await localDocSourcesFound(PROJECT, deps);
    expect(found?.wikis?.map((w) => w.name)).toEqual(["Proj.wiki"]);
    expect(found?.repos?.map((r) => r.name)).toEqual(["app"]);
    onlyAdo(calls);
  });

  test("found: a list that can't be read is null on its own", async () => {
    const { deps } = fake((url) => (url.startsWith(`${ADO}/git/repositories`) ? new Response("", { status: 500 }) : undefined));
    const found = await localDocSourcesFound(PROJECT, deps);
    expect(found?.repos).toBeNull();
    expect(found?.wikis).not.toBeNull();
  });

  test("code repos: id and name; an error gives null", async () => {
    const ok = fake();
    expect(await localCodeRepos(PROJECT, ok.deps)).toEqual([{ id: "r1", name: "app" }]);
    onlyAdo(ok.calls);
    const denied = fake((url) => (url.startsWith(`${ADO}/git/repositories`) ? new Response("", { status: 403 }) : undefined));
    expect(await localCodeRepos(PROJECT, denied.deps)).toBeNull();
  });

  test("wiki pages: null when the wiki list can't be read", async () => {
    const { deps } = fake((url) => (url.startsWith(`${ADO}/wiki/wikis?`) ? new Response("", { status: 500 }) : undefined));
    expect(await localWikiPages(PROJECT, deps)).toBeNull();
  });

  test("unknown ADO addresses send nothing", async () => {
    const { calls, deps } = fake();
    const bad = { ...deps, getAdoUrls: async () => null };
    expect(await localDocSourcesFound(PROJECT, bad)).toBeNull();
    expect(await localCodeRepos(PROJECT, bad)).toBeNull();
    await expect(localDocSourcesStatus(PROJECT, bad)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});
