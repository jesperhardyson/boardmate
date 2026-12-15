import { test, expect, vi } from "vitest";
import { ADO_API_VERSION, type NodeProposal } from "@boardmate/shared";
import { createNode, NodeCancelledError, NodeMaybeCreatedError } from "./node-writer";
import { t } from "../i18n/en-node";

const res = (status: number, body: unknown = {}) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const deps = (fetchFn: ReturnType<typeof vi.fn>) => ({
  adoBaseUrl: "https://ado.contoso.local/tfs/Coll",
  projectId: "proj 1",
  getToken: async () => "tok",
  fetchFn: fetchFn as unknown as typeof fetch,
});

const SPRINT: NodeProposal = { kind: "iteration", parentPath: "Tailspin\\Release 2", name: "Sprint 7", startDate: "2026-11-02", finishDate: "2026-11-13" };

test("iteration: POST to classificationnodes/Iterations/<parent without root> with name and dates", async () => {
  const fetchFn = vi.fn(async () => res(201, { id: 9, identifier: "guid-9" }));
  const out = await createNode(SPRINT, {}, deps(fetchFn));
  expect(out).toEqual({ path: "Tailspin\\Release 2\\Sprint 7" });
  const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(`https://ado.contoso.local/tfs/Coll/proj%201/_apis/wit/classificationnodes/Iterations/Release%202?api-version=${ADO_API_VERSION}`);
  expect(init.method).toBe("POST");
  expect(init.redirect).toBe("error");
  expect(init.headers).toMatchObject({ Authorization: "Bearer tok", "Content-Type": "application/json" });
  expect(JSON.parse(String(init.body))).toEqual({
    name: "Sprint 7",
    attributes: { startDate: "2026-11-02T00:00:00Z", finishDate: "2026-11-13T00:00:00Z" },
  });
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

test("area under the project root: POST to classificationnodes/Areas without a path and without attributes", async () => {
  const fetchFn = vi.fn(async () => res(201, { identifier: "g" }));
  await createNode({ kind: "area", parentPath: "Tailspin", name: "Team Blue" }, {}, deps(fetchFn));
  const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(`https://ado.contoso.local/tfs/Coll/proj%201/_apis/wit/classificationnodes/Areas?api-version=${ADO_API_VERSION}`);
  expect(JSON.parse(String(init.body))).toEqual({ name: "Team Blue" });
});

test("addToTeam: second POST to the team's teamsettings/iterations with the node's identifier", async () => {
  const fetchFn = vi.fn(async (url: string) => (url.includes("classificationnodes") ? res(201, { identifier: "guid-9" }) : res(200, {})));
  const out = await createNode({ ...SPRINT, addToTeam: true }, { team: "Tailspin Team" }, deps(fetchFn));
  expect(out).toEqual({ path: "Tailspin\\Release 2\\Sprint 7" });
  const [url, init] = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
  expect(url).toBe(`https://ado.contoso.local/tfs/Coll/proj%201/Tailspin%20Team/_apis/work/teamsettings/iterations?api-version=${ADO_API_VERSION}`);
  expect(init.method).toBe("POST");
  expect(init.redirect).toBe("error");
  expect(JSON.parse(String(init.body))).toEqual({ id: "guid-9" });
});

test("addToTeam without a known team makes no second POST", async () => {
  const fetchFn = vi.fn(async () => res(201, { identifier: "guid-9" }));
  await createNode({ ...SPRINT, addToTeam: true }, {}, deps(fetchFn));
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

test("the node was created but the team couldn't be updated: result with teamError, no throw", async () => {
  const fetchFn = vi.fn(async (url: string) =>
    url.includes("classificationnodes") ? res(201, { identifier: "guid-9" }) : res(400, { message: "The iteration is already in the team" }),
  );
  const out = await createNode({ ...SPRINT, addToTeam: true }, { team: "T" }, deps(fetchFn));
  expect(out.path).toBe("Tailspin\\Release 2\\Sprint 7");
  expect(out.teamError).toContain("The iteration is already in the team");
});

test("403 gives the permission text, 409 the duplicate text and others ADO's message", async () => {
  await expect(createNode(SPRINT, {}, deps(vi.fn(async () => res(403))))).rejects.toThrow(t("chat.nodeForbidden"));
  expect(t("chat.nodeForbidden")).toBe("You don't have permission to create sprints or areas in the project.");
  await expect(createNode(SPRINT, {}, deps(vi.fn(async () => res(409))))).rejects.toThrow("One with that name already exists.");
  await expect(createNode(SPRINT, {}, deps(vi.fn(async () => res(400, { message: "TF1234: invalid date" }))))).rejects.toThrow(
    "TF1234: invalid date",
  );
  await expect(createNode(SPRINT, {}, deps(vi.fn(async () => res(500))))).rejects.toThrow(/500/);
});

test("network error after POST: may have been created", async () => {
  const fetchFn = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  const e = await createNode(SPRINT, {}, deps(fetchFn)).catch((x: unknown) => x);
  expect(e).toBeInstanceOf(NodeMaybeCreatedError);
  expect((e as Error).message).toBe(t("chat.nodeMaybeCreated"));
});

test("beforeSend that says no: nothing is sent", async () => {
  const fetchFn = vi.fn(async () => res(201, {}));
  await expect(createNode(SPRINT, { beforeSend: () => false }, deps(fetchFn))).rejects.toBeInstanceOf(NodeCancelledError);
  expect(fetchFn).not.toHaveBeenCalled();
});

test("an invalid suggestion is never sent", async () => {
  const fetchFn = vi.fn(async () => res(201, {}));
  await expect(createNode({ ...SPRINT, name: "a/b" }, {}, deps(fetchFn))).rejects.toThrow(/# \$ & %/);
  expect(fetchFn).not.toHaveBeenCalled();
});

test("the node writer's error strings come from i18n", async () => {
  expect(t("chat.nodeCreateFailed")).toBe("couldn't create ({status})");
  expect(t("chat.nodeUnexpected")).toBe("unexpected response from Azure DevOps");
  expect(t("chat.nodeNoResponse")).toBe("Azure DevOps didn't respond");
  expect(t("chat.nodeCancelled")).toBe("discarded — nothing was created");
  await expect(createNode(SPRINT, {}, deps(vi.fn(async () => res(500))))).rejects.toThrow("couldn't create (500)");
});
