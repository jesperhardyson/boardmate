import { test, expect, vi } from "vitest";
import { artifactUri } from "@boardmate/shared/src/reach";
import { addTestCasesToSuite, applyArtifactLink, createTestSuite, postComment, writeWikiPage, type ReachDeps } from "./reach-writer";
import { fill, t } from "../i18n/en-reach";

const P = "11111111-2222-3333-4444-555555555555";
const R = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const U = "99999999-8888-7777-6666-555555555555";

const res = (status: number, body: unknown = {}): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

function deps(responses: (Response | Error)[]): ReachDeps & { fetchFn: ReturnType<typeof vi.fn> } {
  const queue = [...responses];
  const fetchFn = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const next = queue.shift();
    if (!next) throw new Error("no more responses");
    if (next instanceof Error) throw next;
    return next;
  });
  return { adoBaseUrl: "https://dev.azure.com/contoso", projectId: P, getToken: async () => "tok", fetchFn: fetchFn as unknown as typeof fetch & ReturnType<typeof vi.fn>, sleep: async () => {} };
}

const call = (d: { fetchFn: ReturnType<typeof vi.fn> }, i: number) => {
  const [url, init] = d.fetchFn.mock.calls[i] as [string, RequestInit];
  return { url, init, body: init.body ? (JSON.parse(String(init.body)) as unknown) : undefined };
};

const COMMENT = { workItemId: 5, text: "@[0] please **check**", mentions: [{ id: U, displayName: "Anna Smith" }] };

test("postComment: POSTs ADO's mention HTML with the user's token, 7.0-preview.3, no redirects", async () => {
  const d = deps([res(200)]);
  await postComment(COMMENT, d);
  const c = call(d, 0);
  expect(c.url).toBe(`https://dev.azure.com/contoso/${P}/_apis/wit/workItems/5/comments?api-version=7.0-preview.3`);
  expect(c.init.method).toBe("POST");
  expect(c.init.redirect).toBe("error");
  expect((c.init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  expect(c.body).toEqual({ text: `<a href="#" data-vss-mention="version:2.0,${U}">@Anna Smith</a> please <strong>check</strong>` });
});

test("postComment: error mapping; a network error after sending is uncertain; an invalid payload sends nothing", async () => {
  await expect(postComment(COMMENT, deps([res(403)]))).rejects.toThrow(t("reach.forbidden"));
  await expect(postComment(COMMENT, deps([res(404)]))).rejects.toThrow(t("reach.notFound"));
  await expect(postComment(COMMENT, deps([res(429)]))).rejects.toThrow(t("chat.throttled"));
  await expect(postComment(COMMENT, deps([res(400, { message: "Too long" })]))).rejects.toThrow("Comment: Too long");
  const net = await postComment(COMMENT, deps([new TypeError("fetch failed")])).catch((e: unknown) => e as Error & { uncertain?: boolean });
  expect(net?.message).toBe(t("reach.maybeCommented"));
  expect(net?.uncertain).toBe(true);
  const none = deps([]);
  await expect(postComment({ ...COMMENT, text: "@[3] x" }, none)).rejects.toThrow(t("reach.invalid"));
  expect(none.fetchFn).not.toHaveBeenCalled();
});

const LINK = { workItemId: 5, kind: "pull-request" as const, url: artifactUri("pull-request", P, R, 12), label: "PR 12", action: "add" as const };

test("applyArtifactLink add: reads rev, tests it, adds the ArtifactLink with ADO's name", async () => {
  const d = deps([res(200, { rev: 7, relations: [] }), res(200)]);
  await applyArtifactLink(LINK, d);
  expect(call(d, 0).url).toBe(`https://dev.azure.com/contoso/${P}/_apis/wit/workitems/5?$expand=relations&api-version=7.0`);
  const patch = call(d, 1);
  expect(patch.init.method).toBe("PATCH");
  expect(patch.init.redirect).toBe("error");
  expect(patch.body).toEqual([
    { op: "test", path: "/rev", value: 7 },
    { op: "add", path: "/relations/-", value: { rel: "ArtifactLink", url: LINK.url, attributes: { name: "Pull Request" } } },
  ]);
});

test("applyArtifactLink remove: index from the read, tests rev and url", async () => {
  const relations = [{ rel: "System.LinkTypes.Related", url: "x" }, { rel: "ArtifactLink", url: LINK.url.toUpperCase() }];
  const d = deps([res(200, { rev: 9, relations }), res(200)]);
  await applyArtifactLink({ ...LINK, action: "remove" }, d);
  expect(call(d, 1).body).toEqual([
    { op: "test", path: "/rev", value: 9 },
    { op: "test", path: "/relations/1/url", value: LINK.url.toUpperCase() },
    { op: "remove", path: "/relations/1" },
  ]);
});

test("applyArtifactLink: a network error after sending the change is uncertain (the link may have been written)", async () => {
  await expect(applyArtifactLink(LINK, deps([res(200, { rev: 1 }), new TypeError("fetch failed")]))).rejects.toMatchObject({
    uncertain: true,
    message: t("chat.maybeSaved"),
  });
  // A failed read sent nothing: not uncertain.
  const readFail = (await applyArtifactLink(LINK, deps([new TypeError("fetch failed")])).catch((e: unknown) => e)) as { uncertain?: boolean };
  expect(readFail.uncertain).toBeUndefined();
});

test("applyArtifactLink: duplicates, missing links, conflicts, foreign projects and read errors", async () => {
  await expect(applyArtifactLink(LINK, deps([res(200, { rev: 1, relations: [{ rel: "ArtifactLink", url: LINK.url }] })]))).rejects.toThrow(t("reach.alreadyLinked"));
  await expect(applyArtifactLink({ ...LINK, action: "remove" }, deps([res(200, { rev: 1, relations: [] })]))).rejects.toThrow(t("chat.linkMissing"));
  await expect(applyArtifactLink(LINK, deps([res(200, { rev: 1 }), res(412)]))).rejects.toThrow(t("chat.linkChanged"));
  await expect(applyArtifactLink(LINK, deps([res(200, { rev: 1 }), res(400, { typeKey: "TestPatchOperationFailedException", message: "x" })]))).rejects.toThrow(t("chat.linkChanged"));
  await expect(applyArtifactLink(LINK, deps([res(200, { rev: 1 }), res(400, { message: "Rule broken" })]))).rejects.toThrow("Link: Rule broken");
  await expect(applyArtifactLink(LINK, deps([res(200, {})]))).rejects.toThrow(t("chat.linkReadFailed"));
  await expect(applyArtifactLink(LINK, deps([res(403)]))).rejects.toThrow(t("reach.forbidden"));
  const foreign = deps([]);
  await expect(applyArtifactLink({ ...LINK, url: artifactUri("pull-request", R, R, 12) }, foreign)).rejects.toThrow(t("reach.wrongProject"));
  expect(foreign.fetchFn).not.toHaveBeenCalled();
});

const CASES = { planId: 1, planName: "R", suiteId: 2, suiteName: "Sprint 14", items: [{ id: 21, title: "a" }, { id: 22, title: "b" }] };

test("addTestCasesToSuite: one POST to the testplan API; TF26071 is retried once", async () => {
  const d = deps([res(200, { value: [] })]);
  await addTestCasesToSuite(CASES, d);
  expect(call(d, 0).url).toBe(`https://dev.azure.com/contoso/${P}/_apis/testplan/Plans/1/Suites/2/TestCase?api-version=7.0`);
  expect(call(d, 0).body).toEqual([{ workItem: { id: 21 } }, { workItem: { id: 22 } }]);
  const TF = { message: "TF26071: This work item has been changed by someone else since you opened it." };
  const retried = deps([res(409, TF), res(200)]);
  await addTestCasesToSuite(CASES, retried);
  expect(retried.fetchFn).toHaveBeenCalledTimes(2);
  const retried400 = deps([res(400, TF), res(200)]);
  await addTestCasesToSuite(CASES, retried400);
  expect(retried400.fetchFn).toHaveBeenCalledTimes(2);
  await expect(addTestCasesToSuite(CASES, deps([res(409, TF), res(409, TF)]))).rejects.toThrow(t("reach.busy"));
  await expect(addTestCasesToSuite(CASES, deps([res(400, { message: "Not a test case" })]))).rejects.toThrow("Sprint 14: Not a test case");
});

test("createTestSuite: a static suite under the parent; network errors are uncertain", async () => {
  const d = deps([res(200, { id: 44 })]);
  expect(await createTestSuite({ planId: 1, planName: "R", parentSuiteId: 2, parentName: "Root", name: "Sprint 15" }, d)).toBe(44);
  expect(call(d, 0).url).toBe(`https://dev.azure.com/contoso/${P}/_apis/testplan/Plans/1/suites?api-version=7.0`);
  expect(call(d, 0).body).toEqual({ suiteType: "staticTestSuite", name: "Sprint 15", parentSuite: { id: 2 } });
  const net = (await createTestSuite({ planId: 1, planName: "R", parentSuiteId: 2, parentName: "Root", name: "X" }, deps([new TypeError("x")])).catch(
    (e: unknown) => e,
  )) as { uncertain?: boolean };
  expect(net.uncertain).toBe(true);
});

test("test plan writes: only a literal TF26071 (409/400) is retried; other 409s and 5xx show ADO's answer", async () => {
  // A generic 409 is not TF26071: no retry, ADO's message (capped) instead of "busy".
  const conflict = deps([res(409, { message: `Suite already exists ${"x".repeat(400)}` }), res(200)]);
  const e409 = (await addTestCasesToSuite(CASES, conflict).catch((e: unknown) => e)) as Error;
  expect(conflict.fetchFn).toHaveBeenCalledTimes(1);
  expect(e409.message).toMatch(/^Sprint 14: Suite already exists x+…$/);
  expect(e409.message.length).toBeLessThanOrEqual("Sprint 14: ".length + 301);
  expect(e409.message).not.toBe(t("reach.busy"));
  // A 409 without a message: the status, never "busy".
  await expect(addTestCasesToSuite(CASES, deps([res(409), res(200)]))).rejects.toThrow(t("reach.failed").replace("{status}", "409"));
  // A 5xx that merely mentions the code (or "changed by someone else") is not retried.
  const server = deps([res(500, { message: "TF26071: changed by someone else" }), res(200)]);
  await expect(addTestCasesToSuite(CASES, server)).rejects.toThrow(t("reach.failed").replace("{status}", "500"));
  expect(server.fetchFn).toHaveBeenCalledTimes(1);
  const words = deps([res(409, { message: "The item was changed by someone else" }), res(200)]);
  await expect(addTestCasesToSuite(CASES, words)).rejects.toThrow("Sprint 14: The item was changed by someone else");
  expect(words.fetchFn).toHaveBeenCalledTimes(1);
});

test("createTestSuite: retried only on TF26071, never on another 409 or a 5xx", async () => {
  const SUITE = { planId: 1, planName: "R", parentSuiteId: 2, parentName: "Root", name: "Sprint 15" };
  const tf = deps([res(409, { message: "TF26071: changed by someone else" }), res(200, { id: 45 })]);
  expect(await createTestSuite(SUITE, tf)).toBe(45);
  expect(tf.fetchFn).toHaveBeenCalledTimes(2);
  const dup = deps([res(409, { message: "A suite with that name exists" }), res(200, { id: 46 })]);
  await expect(createTestSuite(SUITE, dup)).rejects.toThrow("Sprint 15: A suite with that name exists");
  expect(dup.fetchFn).toHaveBeenCalledTimes(1);
  const down = deps([res(503, { message: "TF26071" }), res(200, { id: 47 })]);
  await expect(createTestSuite(SUITE, down)).rejects.toThrow(t("reach.failed").replace("{status}", "503"));
  expect(down.fetchFn).toHaveBeenCalledTimes(1);
});

// ---- Wiki pages ----

const W = "cccccccc-0000-0000-0000-000000000001";
const PAGE = { wikiId: W, wikiName: "Tailspin.wiki", path: "/Release notes/Sprint 12", mode: "update" as const, content: "# Notes", etag: '"abc"', diff: ["+# Notes"] };

test("writeWikiPage: PUT with If-Match: the read's ETag, the user's token, no redirects", async () => {
  const d = deps([res(200)]);
  await writeWikiPage(PAGE, d);
  const c = call(d, 0);
  expect(c.url).toBe(`https://dev.azure.com/contoso/${P}/_apis/wiki/wikis/${W}/pages?path=%2FRelease%20notes%2FSprint%2012&api-version=7.0`);
  expect(c.init.method).toBe("PUT");
  expect(c.init.redirect).toBe("error");
  expect(c.init.headers).toMatchObject({ Authorization: "Bearer tok", "If-Match": '"abc"' });
  expect(c.body).toEqual({ content: "# Notes" });
});

test("writeWikiPage: 412 (or 409 on update) = the page changed, nothing written; create has no If-Match and 409 = exists", async () => {
  await expect(writeWikiPage(PAGE, deps([res(412)]))).rejects.toThrow(t("reach.wikiChanged"));
  await expect(writeWikiPage(PAGE, deps([res(409)]))).rejects.toThrow(t("reach.wikiChanged"));
  const create = { ...PAGE, mode: "create" as const, etag: undefined };
  const d = deps([res(201)]);
  await writeWikiPage(create, d);
  expect(Object.keys(call(d, 0).init.headers as Record<string, string>)).not.toContain("If-Match");
  await expect(writeWikiPage(create, deps([res(409)]))).rejects.toThrow(t("reach.wikiExists"));
});

test("writeWikiPage: a 404 on create means the parent page is missing — never 'no longer exists'", async () => {
  const create = { ...PAGE, mode: "create" as const, etag: undefined };
  const err = await writeWikiPage(create, deps([res(404, { message: "not found" })])).catch((e: Error) => e);
  expect((err as Error).message).toBe(fill(t("reach.wikiNoParent"), { path: "/Release notes" }));
});

test("writeWikiPage: a code wiki's branch goes with the write; an invalid payload or a network error after sending", async () => {
  const d = deps([res(200)]);
  await writeWikiPage({ ...PAGE, version: "main" }, d);
  expect(call(d, 0).url).toContain("versionDescriptor.version=main&versionDescriptor.versionType=branch");
  await expect(writeWikiPage({ ...PAGE, path: "/a/../b" }, deps([]))).rejects.toThrow(t("reach.invalid"));
  await expect(writeWikiPage(PAGE, deps([new TypeError("network")]))).rejects.toMatchObject({ uncertain: true, message: t("reach.maybeWiki") });
});
