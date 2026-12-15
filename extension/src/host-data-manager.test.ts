import { test, expect, vi, beforeEach } from "vitest";

const getService = vi.fn();
const getExtensionDataManager = vi.fn();

vi.mock("azure-devops-extension-sdk", () => ({
  getService: (...args: unknown[]) => getService(...args),
  getAccessToken: async () => "tok",
  getExtensionContext: () => ({ id: "pub.ext" }),
}));

beforeEach(() => {
  vi.resetModules();
  getService.mockReset();
  getExtensionDataManager.mockReset();
  getExtensionDataManager.mockResolvedValue({ getDocument: vi.fn(), setDocument: vi.fn() });
  getService.mockResolvedValue({ getExtensionDataManager });
});

test("getDataStore and getTemplateStore share one Extension Data manager per iframe", async () => {
  const host = await import("./host");
  const { getTemplateStore } = await import("./host-template-store");
  await Promise.all([host.getDataStore(), getTemplateStore(), host.getDataStore()]);
  expect(getService).toHaveBeenCalledTimes(1);
  expect(getExtensionDataManager).toHaveBeenCalledTimes(1);
});

test("a failed manager call isn't cached — the next attempt makes a new one", async () => {
  const host = await import("./host");
  getExtensionDataManager.mockRejectedValueOnce(new Error("network"));
  await expect(host.getDataStore()).rejects.toThrow("network");
  await host.getDataStore();
  expect(getExtensionDataManager).toHaveBeenCalledTimes(2);
});

test("the manager is renewed after 10 minutes so an expired token doesn't stick", async () => {
  vi.useFakeTimers();
  try {
    const host = await import("./host");
    await host.getDataStore();
    vi.advanceTimersByTime(9 * 60 * 1000);
    await host.getDataStore();
    expect(getExtensionDataManager).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2 * 60 * 1000);
    await host.getDataStore();
    expect(getExtensionDataManager).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

// --- Read errors and concurrent changes (Extension Data) ---

type Doc = Record<string, unknown>;

function manager(docs: Record<string, Doc>) {
  const getDocument = vi.fn(async (_c: string, id: string) => {
    if (!(id in docs)) throw { status: 404, message: "Document does not exist", typeKey: "DocumentDoesNotExistException" };
    return { ...docs[id] };
  });
  const setDocument = vi.fn(async (_c: string, doc: Doc) => {
    const current = docs[doc.id as string];
    if (current && doc.__etag !== current.__etag) throw { status: 400, message: "InvalidDocumentVersionException" };
    if (!current && doc.__etag !== undefined) throw { status: 400, message: "bad etag" };
    const saved = { ...doc, __etag: ((current?.__etag as number) ?? 0) + 1 };
    docs[doc.id as string] = saved;
    return saved;
  });
  getExtensionDataManager.mockResolvedValue({ getDocument, setDocument });
  return { getDocument, setDocument };
}

test("getValue: a document that doesn't exist (404) gives undefined", async () => {
  manager({});
  const host = await import("./host");
  await expect((await host.getDataStore()).getValue("org")).resolves.toBeUndefined();
});

test("getValue: other errors aren't read as empty settings but are shown", async () => {
  getExtensionDataManager.mockResolvedValue({
    getDocument: vi.fn(async () => {
      throw { status: 500, message: "Internal error" };
    }),
    setDocument: vi.fn(),
  });
  const host = await import("./host");
  await expect((await host.getDataStore()).getValue("org")).rejects.toThrow(/Couldn't read the settings: Internal error/);
});

test("setValue uses the etag from the latest read: a change by someone else since then gives a clear error", async () => {
  const docs: Record<string, Doc> = { org: { id: "org", model: "a", __etag: 1 } };
  const { setDocument } = manager(docs);
  const host = await import("./host");
  const ds = await host.getDataStore();
  await ds.getValue("org"); // the page loads
  docs.org = { id: "org", model: "b", __etag: 2 }; // someone else saves
  await expect(ds.setValue("org", { model: "c" })).rejects.toThrow(
    "The settings were changed by someone else – reload the page.",
  );
  expect(setDocument.mock.calls[0][1].__etag).toBe(1);
  expect(docs.org.model).toBe("b");
});

test("a later read refreshes the etag, so a read-merge-write after someone else's save works (no conflict forever)", async () => {
  const docs: Record<string, Doc> = { org: { id: "org", model: "a", __etag: 1 } };
  manager(docs);
  const host = await import("./host");
  const ds = await host.getDataStore();
  await ds.getValue("org");
  docs.org = { id: "org", model: "b", other: "kept", __etag: 2 };
  const fresh = (await ds.getValue<Doc>("org"))!;
  await ds.setValue("org", { ...fresh, model: "c" });
  expect(docs.org).toMatchObject({ model: "c", other: "kept", __etag: 3 });
  // A whole-document writer without a new read also uses the fresh etag.
  await ds.getValue("org");
  await ds.setValue("org", { model: "d" });
  expect(docs.org.model).toBe("d");
});

test("the value's own __etag (the caller's read) wins over a later read in the iframe", async () => {
  const docs: Record<string, Doc> = { org: { id: "org", model: "a", __etag: 1 } };
  manager(docs);
  const host = await import("./host");
  const ds = await host.getDataStore();
  const mine = (await ds.getValue<Doc>("org"))!; // this caller's read
  docs.org = { id: "org", model: "b", __etag: 2 }; // someone else saves
  await ds.getValue("org"); // another reader in the iframe sees the new etag
  await expect(ds.setValue("org", { ...mine, model: "c" })).rejects.toThrow(/changed by someone else/);
  expect(docs.org.model).toBe("b");
});

test("setValue: a non-conflict write error is shown as text, not [object Object]", async () => {
  const docs: Record<string, Doc> = { org: { id: "org", model: "a", __etag: 1 } };
  getExtensionDataManager.mockResolvedValue({
    getDocument: vi.fn(async () => ({ ...docs.org })),
    setDocument: vi.fn(async () => {
      throw { status: 403, message: "Access denied" };
    }),
  });
  const host = await import("./host");
  const ds = await host.getDataStore();
  await ds.getValue("org");
  await expect(ds.setValue("org", { model: "b" })).rejects.toThrow("Couldn't save the settings: Access denied");
});

test("setValue: after our own save the new etag is used (two saves in a row work)", async () => {
  const docs: Record<string, Doc> = { org: { id: "org", model: "a", __etag: 1 } };
  manager(docs);
  const host = await import("./host");
  const ds = await host.getDataStore();
  await ds.getValue("org");
  await ds.setValue("org", { model: "b" });
  await ds.setValue("org", { model: "c" });
  expect(docs.org.model).toBe("c");
});

test("setValue: a document that was missing at read time but created by someone else isn't overwritten", async () => {
  const docs: Record<string, Doc> = {};
  const { setDocument } = manager(docs);
  const host = await import("./host");
  const ds = await host.getDataStore();
  await ds.getValue("org"); // missing
  docs.org = { id: "org", model: "b", __etag: 1 };
  await expect(ds.setValue("org", { model: "c" })).rejects.toThrow(/changed by someone else/);
  expect(setDocument.mock.calls[0][1].__etag).toBeUndefined();
  expect(docs.org.model).toBe("b");
});

test("setValue without an earlier read reads the etag as before", async () => {
  const docs: Record<string, Doc> = { org: { id: "org", model: "a", __etag: 5 } };
  manager(docs);
  const host = await import("./host");
  await (await host.getDataStore()).setValue("org", { model: "b" });
  expect(docs.org).toMatchObject({ model: "b", __etag: 6 });
});
