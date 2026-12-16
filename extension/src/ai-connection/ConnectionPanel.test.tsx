import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, expect, test, vi } from "vitest";
import { ConnectionPanel } from "./ConnectionPanel";
import type { ConnectionStore } from "./connection";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fakeStore = (over: Partial<ConnectionStore> = {}): ConnectionStore => ({
  readPersonal: vi.fn(async () => null),
  writePersonal: vi.fn(async () => undefined),
  clearPersonal: vi.fn(async () => undefined),
  readShared: vi.fn(async () => null),
  writeShared: vi.fn(async () => undefined),
  clearShared: vi.fn(async () => undefined),
  readConfirmed: vi.fn(async () => null),
  confirm: vi.fn(async () => undefined),
  ...over,
});

const chooseShared = async () => fireEvent.click(await screen.findByRole("radio", { name: /Shared key/ }));
const fill = (label: RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

test("each mode says who can read the key", async () => {
  render(<ConnectionPanel store={fakeStore()} />);
  expect(await screen.findByText(/Can read the key: Only that person/)).toBeTruthy();
  expect(screen.getByText(/Can read the setting and any key: Everyone using Boardmate/)).toBeTruthy();
});

test("the shared mode shows the risk before anything is saved", async () => {
  render(<ConnectionPanel store={fakeStore()} />);
  await chooseShared();
  expect(screen.getByRole("note").textContent).toMatch(/can read this setting, and any key, with their browser's developer tools/);
});

test("the shared mode's copy doesn't assume a key, since the organization's own server may need none", async () => {
  render(<ConnectionPanel store={fakeStore()} />);
  await chooseShared();
  expect(screen.getByText(/One setting for everyone/)).toBeTruthy();
  expect(screen.queryByText(/One key for everyone/)).toBeNull();
  expect(screen.getByRole("note").textContent).toMatch(/If you use a key, make one only for Boardmate/);
});

test("a saved setting without a key shows no key hint and no Remove key, but can be removed", async () => {
  const store = fakeStore({
    readShared: vi.fn(async () => ({ provider: "openai-compatible", model: "qwen", apiKey: "", baseUrl: "https://llm.contoso.local/v1" })),
  });
  render(<ConnectionPanel store={store} />);
  await screen.findByRole("button", { name: "Remove setting" });
  expect(screen.queryByText(/A key is saved/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Remove key" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove setting" }));
  await waitFor(() => expect(store.clearShared).toHaveBeenCalledOnce());
  expect((await screen.findByRole("status")).textContent).toBe("The setting is removed.");
});

test("saving a setting without a key doesn't claim a key is saved", async () => {
  const store = fakeStore();
  render(<ConnectionPanel store={store} />);
  await chooseShared();
  fireEvent.change(screen.getByLabelText(/Provider/), { target: { value: "openai-compatible" } });
  fill(/Address/, "https://llm.contoso.local/v1");
  fill(/Model/, "qwen");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("status");
  expect(screen.queryByText(/A key is saved/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Remove key" })).toBeNull();
  expect(screen.getByRole("button", { name: "Remove setting" })).toBeTruthy();
});

test("saving a shared key sends the fields, clears the input and keeps the key out of the page", async () => {
  const store = fakeStore();
  const { container } = render(<ConnectionPanel store={store} />);
  await chooseShared();
  fill(/Model/, "m1");
  fill(/API key/, "typed-secret");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(store.writeShared).toHaveBeenCalledWith({ provider: "openrouter", model: "m1", apiKey: "typed-secret" }, null));
  await screen.findByRole("status");
  expect((screen.getByLabelText(/API key/) as HTMLInputElement).value).toBe("");
  expect(container.innerHTML).not.toContain("typed-secret");
});

test("a failed save keeps the key in the input and says so", async () => {
  const store = fakeStore({ writeShared: vi.fn(async () => { throw new Error("nope typed-secret"); }) });
  render(<ConnectionPanel store={store} />);
  await chooseShared();
  fill(/Model/, "m1");
  fill(/API key/, "typed-secret");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).not.toContain("typed-secret");
  expect((screen.getByLabelText(/API key/) as HTMLInputElement).value).toBe("typed-secret");
});

test("a missing model or key saves nothing", async () => {
  const store = fakeStore();
  render(<ConnectionPanel store={store} />);
  await chooseShared();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(store.writeShared).not.toHaveBeenCalled();
});

test("shared mode offers the fixed providers and the organization's own server, with an address only for that", async () => {
  render(<ConnectionPanel store={fakeStore()} />);
  await chooseShared();
  const options = [...(screen.getByLabelText(/Provider/) as HTMLSelectElement).options].map((o) => o.value);
  expect(options.sort()).toEqual(["openai", "openai-compatible", "openrouter"]);
  expect(screen.queryByLabelText(/Address/)).toBeNull();
});

test("an admin can share the organization's own server, without a key", async () => {
  const store = fakeStore();
  render(<ConnectionPanel store={store} />);
  await chooseShared();
  fireEvent.change(screen.getByLabelText(/Provider/), { target: { value: "openai-compatible" } });
  expect(screen.getByLabelText(/API key/).closest(".dt-field")!.textContent).toMatch(/optional/i);
  fill(/Address/, "https://llm.contoso.local/v1");
  fill(/Model/, "qwen");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(store.writeShared).toHaveBeenCalledWith({ provider: "openai-compatible", model: "qwen", apiKey: "", baseUrl: "https://llm.contoso.local/v1" }, null));
});

test("a fixed provider's key isn't marked optional", async () => {
  render(<ConnectionPanel store={fakeStore()} />);
  await chooseShared();
  expect(screen.getByLabelText(/API key/).closest(".dt-field")!.textContent).not.toMatch(/optional/i);
});

test("personal mode with an own service asks for its address and refuses a plain http one", async () => {
  const store = fakeStore();
  render(<ConnectionPanel store={store} modes={["personal"]} />);
  fireEvent.change(await screen.findByLabelText(/Provider/), { target: { value: "openai-compatible" } });
  fill(/Address/, "http://llm.example/v1");
  fill(/Model/, "m");
  fill(/API key/, "k");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(store.writePersonal).not.toHaveBeenCalled();
  fill(/Address/, "https://llm.example/v1");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(store.writePersonal).toHaveBeenCalledWith({ provider: "openai-compatible", model: "m", apiKey: "k", baseUrl: "https://llm.example/v1" }));
});

test("with only the personal mode, the shared one isn't offered", async () => {
  render(<ConnectionPanel store={fakeStore()} modes={["personal"]} />);
  await screen.findByLabelText(/API key/);
  expect(screen.queryByRole("radio", { name: /Shared key/ })).toBeNull();
});

test("a saved key shows as saved without showing the key, and can be removed", async () => {
  const store = fakeStore({ readShared: vi.fn(async () => ({ provider: "openrouter", model: "m1", apiKey: "stored-secret" })) });
  const { container } = render(<ConnectionPanel store={store} />);
  await chooseShared();
  expect(await screen.findByText(/A key is saved/)).toBeTruthy();
  expect(container.innerHTML).not.toContain("stored-secret");
  fireEvent.click(screen.getByRole("button", { name: "Remove key" }));
  await waitFor(() => expect(store.clearShared).toHaveBeenCalledOnce());
});

test("a read error is shown and nothing can be overwritten", async () => {
  const store = fakeStore({ readShared: vi.fn(async () => { throw new Error("down"); }) });
  render(<ConnectionPanel store={store} />);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

/** A store that keeps what was written, so a second save sees the first. */
const memoryStore = () => {
  let shared: unknown = null;
  return fakeStore({
    readShared: vi.fn(async () => shared),
    writeShared: vi.fn(async (v: object) => {
      shared = v;
    }),
  });
};

test("a blank key field keeps the saved key, as the hint says", async () => {
  const store = memoryStore();
  render(<ConnectionPanel store={store} />);
  await chooseShared();
  fireEvent.change(screen.getByLabelText(/Provider/), { target: { value: "openai-compatible" } });
  fill(/Address/, "https://llm.contoso.local/v1");
  fill(/Model/, "qwen");
  fill(/API key/, "k");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText(/A key is saved/);
  fill(/Address/, "https://llm.contoso.local/v1");
  fill(/Model/, "qwen2");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(store.writeShared).toHaveBeenCalledTimes(2));
  expect(vi.mocked(store.writeShared).mock.calls[1]![0]).toEqual({ provider: "openai-compatible", model: "qwen2", apiKey: "k", baseUrl: "https://llm.contoso.local/v1" });
});

test("a blank key field keeps the saved personal key, as the hint says", async () => {
  let personal: unknown = null;
  const store = fakeStore({
    readPersonal: vi.fn(async () => personal),
    writePersonal: vi.fn(async (v: object) => {
      personal = v;
    }),
  });
  render(<ConnectionPanel store={store} modes={["personal"]} />);
  fireEvent.change(await screen.findByLabelText(/Provider/), { target: { value: "openai" } });
  fill(/Model/, "gpt-4.1-mini");
  fill(/API key/, "personal-k");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText(/A key is saved/);
  fill(/Model/, "gpt-4.1");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(store.writePersonal).toHaveBeenCalledTimes(2));
  expect(vi.mocked(store.writePersonal).mock.calls[1]![0]).toEqual({ provider: "openai", model: "gpt-4.1", apiKey: "personal-k" });
  expect(store.writeShared).not.toHaveBeenCalled();
});

test("switching to a provider that needs a key still asks for one", async () => {
  const store = memoryStore();
  await store.writeShared({ provider: "openai-compatible", model: "qwen", apiKey: "k", baseUrl: "https://llm.contoso.local/v1" });
  vi.mocked(store.writeShared).mockClear();
  render(<ConnectionPanel store={store} />);
  await screen.findByText(/A key is saved/);
  fireEvent.change(screen.getByLabelText(/Provider/), { target: { value: "openai" } });
  fill(/Model/, "gpt-4.1-mini");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Enter a model and a key/);
  expect(store.writeShared).not.toHaveBeenCalled();
});

const ownServer = { provider: "openai-compatible", model: "qwen", apiKey: "k", baseUrl: "https://a/v1" };

test("a blank key field doesn't carry the saved key to a new address", async () => {
  const store = memoryStore();
  await store.writeShared(ownServer);
  vi.mocked(store.writeShared).mockClear();
  render(<ConnectionPanel store={store} />);
  await screen.findByText(/A key is saved/);
  fill(/Address/, "https://b/v1");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Enter the key again for the new address.");
  expect(store.writeShared).not.toHaveBeenCalled();
});

test("the same address, written differently, keeps the saved key", async () => {
  const store = memoryStore();
  await store.writeShared(ownServer);
  vi.mocked(store.writeShared).mockClear();
  render(<ConnectionPanel store={store} />);
  await screen.findByText(/A key is saved/);
  fill(/Address/, "https://a/v1/");
  fill(/Model/, "qwen2");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(store.writeShared).toHaveBeenCalledOnce());
  expect(vi.mocked(store.writeShared).mock.calls[0]![0]).toMatchObject({ model: "qwen2", apiKey: "k" });
});

test("the saved address is shown, so a model-only edit of your own server needs no retyping", async () => {
  const store = memoryStore();
  await store.writeShared(ownServer);
  vi.mocked(store.writeShared).mockClear();
  render(<ConnectionPanel store={store} />);
  expect(((await screen.findByLabelText(/Address/)) as HTMLInputElement).value).toBe("https://a/v1");
  fill(/Model/, "qwen2");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(store.writeShared).toHaveBeenCalledWith({ provider: "openai-compatible", model: "qwen2", apiKey: "k", baseUrl: "https://a/v1" }, null));
  expect(screen.getByRole("status").textContent).toBe("Saved.");
});

test("a shared save sends the version from the panel's read; someone else's change since then is shown, not overwritten", async () => {
  const { SharedConflict } = await import("./connection");
  const store = fakeStore({
    readShared: vi.fn(async () => ({ provider: "openrouter", model: "m", apiKey: "k", __etag: 4 })),
    writeShared: vi.fn(async () => {
      throw new SharedConflict();
    }),
  });
  render(<ConnectionPanel store={store} />);
  await screen.findByText(/A key is saved/);
  fill(/Model/, "m2");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Someone else changed the shared setting/);
  expect(vi.mocked(store.writeShared).mock.calls[0]![1]).toBe(4);
});

test("after a shared save the next save sends the new version, and onSaved runs after a save and a removal", async () => {
  const onSaved = vi.fn();
  const store = fakeStore({ writeShared: vi.fn(async () => 9) });
  render(<ConnectionPanel store={store} onSaved={onSaved} />);
  await chooseShared();
  fill(/Model/, "m1");
  fill(/API key/, "k1");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByText(/A key is saved/);
  expect(vi.mocked(store.writeShared).mock.calls[0]![1]).toBeNull();
  fill(/API key/, "k2");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(store.writeShared).toHaveBeenCalledTimes(2));
  expect(vi.mocked(store.writeShared).mock.calls[1]![1]).toBe(9);
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: /Remove/ }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(3));
});

// Test connection: reads the form like Save, sends one test with the real test module, and saves nothing.

const modelList = (...ids: string[]) => new Response(JSON.stringify({ data: ids.map((id) => ({ id })) }), { status: 200, headers: { "Content-Type": "application/json" } });
const stubFetch = (impl: (url: string, init?: RequestInit) => Promise<Response>) => {
  const fn = vi.fn<typeof fetch>((input, init) => impl(String(input), init));
  vi.stubGlobal("fetch", fn);
  return fn;
};
const authOf = (fn: ReturnType<typeof stubFetch>, call = 0) => new Headers(fn.mock.calls[call]![1]?.headers).get("Authorization");
const clickTest = () => fireEvent.click(screen.getByRole("button", { name: "Test connection" }));

test("Test with a typed key checks OpenRouter's key, then its model list, and shows the OK message, store not written", async () => {
  const fetchFn = stubFetch(async (url) => (url.endsWith("/key") ? new Response("{}", { status: 200 }) : modelList("m1")));
  const store = fakeStore();
  render(<ConnectionPanel store={store} modes={["personal"]} />);
  await screen.findByLabelText(/API key/);
  fill(/Model/, "m1");
  fill(/API key/, "typed-secret");
  clickTest();
  expect((await screen.findByRole("status")).textContent).toBe("Connected.");
  expect(fetchFn.mock.calls.map(([url]) => url)).toEqual(["https://openrouter.ai/api/v1/key", "https://openrouter.ai/api/v1/models"]);
  expect(authOf(fetchFn)).toBe("Bearer typed-secret");
  expect(store.writePersonal).not.toHaveBeenCalled();
  expect(store.writeShared).not.toHaveBeenCalled();
  expect((screen.getByLabelText(/API key/) as HTMLInputElement).value).toBe("typed-secret");
});

test("a model missing from the server's list is OK with a note", async () => {
  stubFetch(async () => modelList("other"));
  render(<ConnectionPanel store={fakeStore()} modes={["personal"]} />);
  await screen.findByLabelText(/API key/);
  fill(/Model/, "m1");
  fill(/API key/, "k");
  clickTest();
  expect((await screen.findByRole("status")).textContent).toBe("Connected, but the model m1 isn't in the server's model list. Check the name.");
});

test("blank key + saved key + same address uses the saved key", async () => {
  const fetchFn = stubFetch(async () => modelList("qwen"));
  const store = memoryStore();
  await store.writeShared(ownServer);
  vi.mocked(store.writeShared).mockClear();
  render(<ConnectionPanel store={store} />);
  await screen.findByText(/A key is saved/);
  clickTest();
  expect((await screen.findByRole("status")).textContent).toBe("Connected.");
  expect(fetchFn).toHaveBeenCalledOnce();
  expect(fetchFn.mock.calls[0]![0]).toBe("https://a/v1/models");
  expect(authOf(fetchFn)).toBe("Bearer k");
  expect(store.writeShared).not.toHaveBeenCalled();
});

test("blank key + edited address shows \"Enter the key again for the new address.\" and fetch is not called", async () => {
  const fetchFn = stubFetch(async () => modelList("qwen"));
  const store = memoryStore();
  await store.writeShared(ownServer);
  render(<ConnectionPanel store={store} />);
  await screen.findByText(/A key is saved/);
  fill(/Address/, "https://b/v1");
  clickTest();
  expect((await screen.findByRole("alert")).textContent).toBe("Enter the key again for the new address.");
  expect(fetchFn).not.toHaveBeenCalled();
});

test("double click → one fetch; Save and Test are disabled while it runs", async () => {
  let answer: (r: Response) => void = () => undefined;
  const fetchFn = stubFetch(() => new Promise<Response>((resolve) => (answer = resolve)));
  render(<ConnectionPanel store={fakeStore()} modes={["personal"]} />);
  await screen.findByLabelText(/API key/);
  fill(/Model/, "m1");
  fill(/API key/, "k");
  clickTest();
  clickTest();
  await waitFor(() => expect(fetchFn).toHaveBeenCalledOnce());
  expect((screen.getByRole("button", { name: "Test connection" }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  // One test run: OpenRouter's /key, then /models.
  answer(new Response("{}", { status: 200 }));
  await waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(2));
  answer(modelList("m1"));
  await screen.findByRole("status");
  expect(fetchFn).toHaveBeenCalledTimes(2);
  expect((screen.getByRole("button", { name: "Test connection" }) as HTMLButtonElement).disabled).toBe(false);
});

test("openai-compatible blocked shows location.origin", async () => {
  stubFetch(async () => {
    throw new TypeError("Failed to fetch");
  });
  render(<ConnectionPanel store={fakeStore()} modes={["personal"]} />);
  fireEvent.change(await screen.findByLabelText(/Provider/), { target: { value: "openai-compatible" } });
  fill(/Address/, "https://llm.contoso.com/v1");
  fill(/Model/, "qwen");
  clickTest();
  const alert = (await screen.findByRole("alert")).textContent ?? "";
  expect(alert).toContain(`Allow ${location.origin} in the server's CORS settings`);
  expect(alert).not.toMatch(/local network/);
});

test("openai-compatible blocked on a private address also mentions the browser's private network access", async () => {
  stubFetch(async () => {
    throw new TypeError("Failed to fetch");
  });
  render(<ConnectionPanel store={fakeStore()} modes={["personal"]} />);
  fireEvent.change(await screen.findByLabelText(/Provider/), { target: { value: "openai-compatible" } });
  fill(/Address/, "http://localhost:11434/v1");
  fill(/Model/, "llama3");
  clickTest();
  const alert = (await screen.findByRole("alert")).textContent ?? "";
  expect(alert).toContain(location.origin);
  expect(alert).toMatch(/local network/);
});

test("openrouter blocked shows no origin hint", async () => {
  stubFetch(async () => {
    throw new TypeError("Failed to fetch");
  });
  render(<ConnectionPanel store={fakeStore()} modes={["personal"]} />);
  await screen.findByLabelText(/API key/);
  fill(/Model/, "m1");
  fill(/API key/, "k");
  clickTest();
  const alert = (await screen.findByRole("alert")).textContent ?? "";
  expect(alert).not.toContain(location.origin);
  expect(alert).not.toMatch(/CORS/);
});

test("a refused key says so, and a server that wants a key when none was sent says it needs one", async () => {
  stubFetch(async () => new Response("", { status: 401 }));
  render(<ConnectionPanel store={fakeStore()} modes={["personal"]} />);
  fireEvent.change(await screen.findByLabelText(/Provider/), { target: { value: "openai-compatible" } });
  fill(/Address/, "https://llm.contoso.com/v1");
  fill(/Model/, "qwen");
  clickTest();
  expect((await screen.findByRole("alert")).textContent).toMatch(/needs a key/);
  fill(/API key/, "k");
  clickTest();
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/didn't accept the key/));
});

test("changing the provider clears the last test's result", async () => {
  stubFetch(async () => new Response("", { status: 401 }));
  render(<ConnectionPanel store={fakeStore()} modes={["personal"]} />);
  await screen.findByLabelText(/API key/);
  fill(/Model/, "m1");
  fill(/API key/, "k");
  clickTest();
  expect((await screen.findByRole("alert")).textContent).toMatch(/didn't accept the key/);
  fireEvent.change(screen.getByLabelText(/Provider/), { target: { value: "openai" } });
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
