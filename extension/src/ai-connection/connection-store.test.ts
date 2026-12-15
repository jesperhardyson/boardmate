import { expect, test, vi } from "vitest";
import { createConnectionStore, type DataPort } from "./connection-store";

const personal = { provider: "openrouter", model: "m", apiKey: "own-secret-key" };
const conn = { source: "shared" as const, provider: "openrouter" as const, model: "m", apiKey: "shared-secret-key", baseUrl: "https://openrouter.ai/api/v1", auth: "bearer" as const };

const port = (over: Partial<DataPort> = {}): DataPort => ({
  getDocument: vi.fn(async () => ({})),
  setDocument: vi.fn(async (_c, d) => d),
  deleteDocument: vi.fn(async () => undefined),
  ...over,
});

test("personal keys and confirmations live in the user's own scope", async () => {
  const p = port();
  const store = createConnectionStore(p);
  await store.writePersonal(personal);
  await store.confirm(conn);
  await store.readPersonal();
  await store.readConfirmed();
  await store.clearPersonal();
  for (const mock of [p.setDocument, p.getDocument, p.deleteDocument]) {
    for (const call of vi.mocked(mock).mock.calls) expect(call[2]).toEqual({ scopeType: "User" });
  }
});

test("the shared key lives in the organization's scope", async () => {
  const p = port();
  const store = createConnectionStore(p);
  await store.writeShared(personal);
  await store.readShared();
  await store.clearShared();
  for (const mock of [p.setDocument, p.getDocument, p.deleteDocument]) {
    expect(vi.mocked(mock).mock.calls[0]![2]).toBeUndefined();
    expect(vi.mocked(mock).mock.calls[0]![0]).toBe("boardmate-ai");
  }
});

test("a saved document replaces the old one whatever its version", async () => {
  const p = port();
  await createConnectionStore(p).writeShared(personal);
  expect(vi.mocked(p.setDocument).mock.calls[0]![1]).toMatchObject({ id: "shared", __etag: -1, apiKey: "own-secret-key" });
});

test("a confirmation stores fingerprints, never the key", async () => {
  const p = port();
  await createConnectionStore(p).confirm(conn);
  expect(JSON.stringify(vi.mocked(p.setDocument).mock.calls[0]![1])).not.toContain("shared-secret-key");
});

test("a missing document reads as null, in both shapes Azure DevOps may report it", async () => {
  const shapes = [Object.assign(new Error("x"), { status: 404 }), { typeKey: "DocumentDoesNotExistException" }];
  for (const e of shapes) {
    const store = createConnectionStore(port({ getDocument: async () => { throw e; } }));
    expect(await store.readShared()).toBeNull();
    expect(await store.readPersonal()).toBeNull();
    expect(await store.readConfirmed()).toBeNull();
  }
});

test("any other read error is thrown", async () => {
  const store = createConnectionStore(port({ getDocument: async () => { throw Object.assign(new Error("denied"), { status: 403 }); } }));
  await expect(store.readShared()).rejects.toThrow("denied");
});

test("clearing what isn't there is fine, other errors aren't", async () => {
  const gone = createConnectionStore(port({ deleteDocument: async () => { throw Object.assign(new Error("x"), { status: 404 }); } }));
  await expect(gone.clearPersonal()).resolves.toBeUndefined();
  const denied = createConnectionStore(port({ deleteDocument: async () => { throw Object.assign(new Error("denied"), { status: 403 }); } }));
  await expect(denied.clearShared()).rejects.toThrow("denied");
});
