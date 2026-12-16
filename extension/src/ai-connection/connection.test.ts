import { describe, expect, test } from "vitest";
import { createConnectionStore, type DataPort } from "./connection-store";
import { cleanAddress, parsePersonalConnection, parseSharedConnection, resolveConnection } from "./connection";

const OPENROUTER = "https://openrouter.ai/api/v1";

/** Extension Data in memory, one map per scope, answering a missing document like Azure DevOps does. */
export function fakeData(): DataPort & { docs: Map<string, object>; failRead?: unknown } {
  const docs = new Map<string, object>();
  const key = (c: string, id: string, o?: { scopeType: string }) => `${o?.scopeType ?? "Default"}/${c}/${id}`;
  const fake: DataPort & { docs: Map<string, object>; failRead?: unknown } = {
    docs,
    getDocument: async (c, id, o) => {
      if (fake.failRead) throw fake.failRead;
      const d = docs.get(key(c, id, o));
      if (!d) throw Object.assign(new Error("missing"), { status: 404 });
      return d;
    },
    setDocument: async (c, doc, o) => {
      docs.set(key(c, (doc as { id: string }).id, o), doc);
      return doc;
    },
    deleteDocument: async (c, id, o) => {
      docs.delete(key(c, id, o));
    },
  };
  return fake;
}

const shared = { provider: "openrouter", model: "m1", apiKey: "shared-key" };

describe("parseSharedConnection: the document anyone can write", () => {
  test("uses the provider's fixed address", () => {
    expect(parseSharedConnection(shared)).toEqual({ provider: "openrouter", model: "m1", apiKey: "shared-key", baseUrl: OPENROUTER, auth: "bearer" });
    expect(parseSharedConnection({ ...shared, provider: "openai" })?.baseUrl).toBe("https://api.openai.com/v1");
  });

  test("ignores an address in the document, so a writer can't redirect anyone", () => {
    expect(parseSharedConnection({ ...shared, baseUrl: "https://evil.example/v1", url: "https://evil.example" })?.baseUrl).toBe(OPENROUTER);
  });

  test("keeps the organization's own OpenAI-compatible address, which every user then confirms", () => {
    const own = { provider: "openai-compatible", baseUrl: "https://llm.contoso.local/v1", model: "qwen", apiKey: "k" };
    expect(parseSharedConnection(own)).toEqual({ ...own, auth: "bearer" });
    expect(parseSharedConnection({ ...own, baseUrl: "http://llm.contoso.local/v1" })).toBeNull();
    expect(parseSharedConnection({ ...own, baseUrl: undefined })).toBeNull();
  });

  test("a fixed provider ignores an address in the document", () => {
    expect(parseSharedConnection({ ...shared, provider: "openai", baseUrl: "https://evil.example" })?.baseUrl).toBe("https://api.openai.com/v1");
  });

  test("the key may be empty only for an OpenAI-compatible server", () => {
    const own = { provider: "openai-compatible", baseUrl: "https://llm.contoso.local/v1", model: "qwen", apiKey: "" };
    expect(parseSharedConnection(own)?.apiKey).toBe("");
    expect(parseSharedConnection({ ...shared, provider: "openai", apiKey: "" })).toBeNull();
    expect(parseSharedConnection({ ...own, apiKey: undefined })).toBeNull();
  });

  test.each(["azure-openai", "anthropic", "evil", "", 3, null])("refuses the provider %s", (provider) => {
    expect(parseSharedConnection({ ...shared, provider })).toBeNull();
  });

  test.each([null, "x", 3, [], {}, { ...shared, model: "" }, { ...shared, apiKey: "  " }, { ...shared, apiKey: 3 }, { ...shared, model: "m".repeat(201) }])("refuses junk: %j", (raw) => {
    expect(parseSharedConnection(raw)).toBeNull();
  });
});

describe("parsePersonalConnection: the user's own document", () => {
  const own = { provider: "openai-compatible", model: "m", apiKey: "k", baseUrl: "https://llm.corp.example/v1/" };

  test("allows the user's own address, without a trailing slash, with the provider's auth", () => {
    expect(parsePersonalConnection(own)).toEqual({ provider: "openai-compatible", model: "m", apiKey: "k", baseUrl: "https://llm.corp.example/v1", auth: "bearer" });
    expect(parsePersonalConnection({ ...own, provider: "azure-openai" })?.auth).toBe("api-key");
  });

  test("a provider with a fixed address always uses it", () => {
    expect(parsePersonalConnection({ ...own, provider: "openrouter" })?.baseUrl).toBe(OPENROUTER);
  });

  test.each(["http://llm.example/v1", "https://user:pw@llm.example/v1", "https://llm.example/v1?x=1", "https://llm.example/v1#a", "not a url", "", undefined])("refuses the address %s", (baseUrl) => {
    expect(parsePersonalConnection({ ...own, baseUrl })).toBeNull();
  });

  test("the key may be empty only for an OpenAI-compatible server", () => {
    expect(parsePersonalConnection({ ...own, apiKey: "" })?.apiKey).toBe("");
    expect(parsePersonalConnection({ ...own, apiKey: "   " })?.apiKey).toBe("");
    expect(parsePersonalConnection({ ...own, provider: "openai", apiKey: "" })).toBeNull();
    expect(parsePersonalConnection({ ...own, provider: "azure-openai", apiKey: "" })).toBeNull();
  });

  test("Anthropic waits until it has been run live from the browser", () => {
    expect(parsePersonalConnection({ ...own, provider: "anthropic" })).toBeNull();
  });
});

describe("cleanAddress", () => {
  test.each([
    ["https://llm.local/v1/", "https://llm.local/v1"],
    ["http://localhost:11434/v1", "http://localhost:11434/v1"],
    ["http://127.0.0.1:8000/v1", "http://127.0.0.1:8000/v1"],
    ["http://[::1]:8000/v1", "http://[::1]:8000/v1"],
  ])("accepts %s", (raw, clean) => {
    expect(cleanAddress(raw)).toBe(clean);
  });

  test.each(["http://llm.local/v1", "http://localhost.evil.example/v1", "http://127.0.0.2/v1", "https://llm.local/v1?x", "https://llm.local/v1#a", "https://llm.local/v1?", "https://llm.local/v1#", "https://u:p@llm.local/v1", "ftp://llm.local", "not a url", 3])("refuses %s", (raw) => {
    expect(cleanAddress(raw)).toBeNull();
  });
});

describe("resolveConnection", () => {
  const setup = () => {
    const data = fakeData();
    return { data, store: createConnectionStore(data) };
  };

  test("nothing saved: not configured", async () => {
    expect(await resolveConnection(setup().store)).toEqual({ kind: "not-configured" });
  });

  test("a personal key is ready at once when the organization has no shared setting", async () => {
    const { store } = setup();
    await store.writePersonal({ provider: "openrouter", model: "own", apiKey: "own-key" });
    const r = await resolveConnection(store);
    expect(r).toMatchObject({ kind: "ready", connection: { source: "personal", apiKey: "own-key" } });
  });

  test("the organization's shared setting goes before a personal key, and is still confirmed first", async () => {
    const { store } = setup();
    await store.writePersonal({ provider: "openrouter", model: "own", apiKey: "own-key" });
    await store.writeShared(shared);
    const r = await resolveConnection(store);
    expect(r).toMatchObject({ kind: "needs-confirmation", connection: { source: "shared", apiKey: "shared-key" } });
  });

  test("a shared setting that can't be read stops a personal key too, so it can't go around the organization", async () => {
    const data = fakeData();
    const store = createConnectionStore(data);
    await store.writePersonal({ provider: "openrouter", model: "own", apiKey: "own-key" });
    data.failRead = Object.assign(new Error("down"), { status: 503 });
    await expect(resolveConnection(store)).rejects.toThrow();
  });

  test("a first shared key needs confirmation, and then it's ready", async () => {
    const { store } = setup();
    await store.writeShared(shared);
    const first = await resolveConnection(store);
    expect(first).toMatchObject({ kind: "needs-confirmation", changed: ["provider", "model", "key", "address"], connection: { source: "shared" } });
    if (first.kind !== "needs-confirmation") throw new Error("unexpected");
    await store.confirm(first.connection);
    expect(await resolveConnection(store)).toMatchObject({ kind: "ready", connection: { source: "shared", apiKey: "shared-key" } });
  });

  test.each([
    [{ provider: "openai" }, ["provider", "address"]],
    [{ model: "m2" }, ["model"]],
    [{ apiKey: "someone-elses-key" }, ["key"]],
    [{ model: "m2", apiKey: "someone-elses-key" }, ["model", "key"]],
  ])("a shared setting changed by %j asks again and names the change", async (change, changed) => {
    const { store } = setup();
    await store.writeShared(shared);
    const first = await resolveConnection(store);
    if (first.kind !== "needs-confirmation") throw new Error("unexpected");
    await store.confirm(first.connection);
    await store.writeShared({ ...shared, ...change });
    expect(await resolveConnection(store)).toMatchObject({ kind: "needs-confirmation", changed });
  });

  test("someone pointing the shared setting at another server makes every user confirm the new address", async () => {
    const { store } = setup();
    const own = { provider: "openai-compatible", baseUrl: "https://llm.contoso.local/v1", model: "qwen", apiKey: "" };
    await store.writeShared(own);
    const first = await resolveConnection(store);
    if (first.kind !== "needs-confirmation") throw new Error("unexpected");
    await store.confirm(first.connection);
    expect(await resolveConnection(store)).toMatchObject({ kind: "ready", connection: { baseUrl: "https://llm.contoso.local/v1" } });
    await store.writeShared({ ...own, baseUrl: "https://attacker.example/v1" });
    expect(await resolveConnection(store)).toMatchObject({ kind: "needs-confirmation", changed: ["address"], firstTime: false, connection: { baseUrl: "https://attacker.example/v1" } });
  });

  test("a confirmation saved before addresses were confirmed counts as none", async () => {
    const { data, store } = setup();
    await store.writeShared(shared);
    data.docs.set("User/boardmate-ai/confirmed", { id: "confirmed", provider: "openrouter", model: "m1", keyHash: "x" });
    expect(await resolveConnection(store)).toMatchObject({ kind: "needs-confirmation", firstTime: true });
  });

  test("junk in the shared document counts as not configured", async () => {
    const { store } = setup();
    await store.writeShared({ provider: "evil", model: "m", apiKey: "k" });
    expect(await resolveConnection(store)).toEqual({ kind: "not-configured" });
  });

  test("a personal key that is removed falls back to the shared key, which asks if it's new", async () => {
    const { store } = setup();
    await store.writeShared(shared);
    await store.writePersonal({ provider: "openrouter", model: "own", apiKey: "own-key" });
    await store.clearPersonal();
    expect(await resolveConnection(store)).toMatchObject({ kind: "needs-confirmation", connection: { source: "shared" } });
  });

  test("a read failure throws, so it never looks like not configured", async () => {
    const { data, store } = setup();
    data.failRead = Object.assign(new Error("down"), { status: 503 });
    await expect(resolveConnection(store)).rejects.toThrow("down");
  });
});
