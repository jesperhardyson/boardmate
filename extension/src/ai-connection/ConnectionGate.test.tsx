import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { useEffect } from "preact/hooks";
import { afterEach, expect, test, vi } from "vitest";
import { ConnectionGate, hostOf } from "./ConnectionGate";
import { createConnectionStore } from "./connection-store";
import { fakeData } from "./connection.test";

afterEach(cleanup);

const shared = { provider: "openrouter", model: "m1", apiKey: "shared-key" };
const child = (c: { source: string }) => <p>feature with {c.source}</p>;

test("with nothing saved it offers the user's own key, not the shared one", async () => {
  render(<ConnectionGate store={createConnectionStore(fakeData())} onCancel={vi.fn()}>{child}</ConnectionGate>);
  expect(await screen.findByLabelText(/API key/)).toBeTruthy();
  expect(screen.queryByRole("radio", { name: /Shared key/ })).toBeNull();
  expect(screen.queryByText(/feature with/)).toBeNull();
});

test("a new shared key waits for the user, and the feature starts after accepting", async () => {
  const store = createConnectionStore(fakeData());
  await store.writeShared(shared);
  render(<ConnectionGate store={store} onCancel={vi.fn()}>{child}</ConnectionGate>);
  fireEvent.click(await screen.findByRole("button", { name: "Use this setting and send" }));
  expect(await screen.findByText("feature with shared")).toBeTruthy();
  expect(await store.readConfirmed()).not.toBeNull();
});

test("declining starts nothing and confirms nothing", async () => {
  const store = createConnectionStore(fakeData());
  await store.writeShared(shared);
  const onCancel = vi.fn();
  render(<ConnectionGate store={store} onCancel={onCancel}>{child}</ConnectionGate>);
  fireEvent.click(await screen.findByRole("button", { name: "Don't send" }));
  expect(onCancel).toHaveBeenCalledOnce();
  expect(screen.queryByText(/feature with/)).toBeNull();
  expect(await store.readConfirmed()).toBeNull();
});

test("a personal key goes straight to the feature", async () => {
  const store = createConnectionStore(fakeData());
  await store.writePersonal({ provider: "openrouter", model: "m", apiKey: "own" });
  render(<ConnectionGate store={store} onCancel={vi.fn()}>{child}</ConnectionGate>);
  expect(await screen.findByText("feature with personal")).toBeTruthy();
});

test("a key saved in the gate starts the feature", async () => {
  render(<ConnectionGate store={createConnectionStore(fakeData())} onCancel={vi.fn()}>{child}</ConnectionGate>);
  fireEvent.input(await screen.findByLabelText(/API key/), { target: { value: "own" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.getByText("feature with personal")).toBeTruthy());
});

test("a read failure shows an error and no form that could overwrite anything", async () => {
  const data = fakeData();
  data.failRead = Object.assign(new Error("down"), { status: 503 });
  render(<ConnectionGate store={createConnectionStore(data)} onCancel={vi.fn()}>{child}</ConnectionGate>);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByLabelText(/API key/)).toBeNull();
});

/** A feature that, like test steps, sends with its key as soon as it mounts. */
function startsOnMount() {
  const sentWith: string[] = [];
  const Feature = ({ apiKey }: { apiKey: string }) => {
    useEffect(() => {
      sentWith.push(apiKey);
    }, []);
    return <p>feature</p>;
  };
  return { sentWith, children: (c: { apiKey: string }) => <Feature apiKey={c.apiKey} /> };
}

async function personalStore() {
  const store = createConnectionStore(fakeData());
  await store.writePersonal({ provider: "openrouter", model: "m", apiKey: "old-key" });
  return store;
}

test("only a personal key can be changed from the gate", async () => {
  const first = render(<ConnectionGate store={await personalStore()} onCancel={vi.fn()}>{child}</ConnectionGate>);
  expect(await first.findByRole("button", { name: "Change key" })).toBeTruthy();
  first.unmount();

  const store = createConnectionStore(fakeData());
  await store.writeShared(shared);
  await store.confirm({ ...shared, provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", auth: "bearer", source: "shared" });
  render(<ConnectionGate store={store} onCancel={vi.fn()}>{child}</ConnectionGate>);
  expect(await screen.findByText("feature with shared")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Change key" })).toBeNull();
});

test("going back from the form sends nothing again", async () => {
  const f = startsOnMount();
  render(<ConnectionGate store={await personalStore()} onCancel={vi.fn()}>{f.children}</ConnectionGate>);
  fireEvent.click(await screen.findByRole("button", { name: "Change key" }));
  expect(await screen.findByLabelText(/API key/)).toBeTruthy();
  expect(screen.getByText("feature").closest("[hidden]")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(screen.queryByLabelText(/API key/)).toBeNull());
  expect(screen.getByText("feature").closest("[hidden]")).toBeNull();
  expect(f.sentWith).toEqual(["old-key"]);
});

test("a changed key restarts the feature with the new key only", async () => {
  const store = await personalStore();
  const f = startsOnMount();
  render(<ConnectionGate store={store} onCancel={vi.fn()}>{f.children}</ConnectionGate>);
  fireEvent.click(await screen.findByRole("button", { name: "Change key" }));
  fireEvent.input(await screen.findByLabelText(/API key/), { target: { value: "new-key" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(f.sentWith).toEqual(["old-key", "new-key"]));
  expect(screen.queryByLabelText(/API key/)).toBeNull();
});

test("once the organization saves a shared key, a personal key isn't used and can't be changed from the gate", async () => {
  const store = await personalStore();
  await store.writeShared(shared);
  const f = startsOnMount();
  render(<ConnectionGate store={store} onCancel={vi.fn()}>{f.children}</ConnectionGate>);
  // The shared setting is confirmed first; nothing is sent with either key before that.
  fireEvent.click(await screen.findByRole("button", { name: "Use this setting and send" }));
  expect(await screen.findByText(/with the organization's shared key/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Change key" })).toBeNull();
  await waitFor(() => expect(f.sentWith).toEqual(["shared-key"]));
});

test("a ready connection always says where the content goes, and which kind of key sends it", async () => {
  const personal = createConnectionStore(fakeData());
  await personal.writePersonal({ provider: "openrouter", model: "m", apiKey: "own" });
  const first = render(<ConnectionGate store={personal} onCancel={vi.fn()}>{child}</ConnectionGate>);
  expect(await first.findByText("Content is sent to OpenRouter with your personal key.")).toBeTruthy();
  first.unmount();

  const shared_ = createConnectionStore(fakeData());
  await shared_.writeShared({ ...shared, provider: "openai" });
  render(<ConnectionGate store={shared_} onCancel={vi.fn()}>{child}</ConnectionGate>);
  fireEvent.click(await screen.findByRole("button", { name: "Use this setting and send" }));
  expect(await screen.findByText("Content is sent to OpenAI with the organization's shared key.")).toBeTruthy();
});

test("the ready line names the host of your own server, and says so when there is no key", async () => {
  const own = { provider: "openai-compatible", model: "m", baseUrl: "https://ai.contoso.local/v1" };
  const withKey = createConnectionStore(fakeData());
  await withKey.writePersonal({ ...own, apiKey: "k" });
  const first = render(<ConnectionGate store={withKey} onCancel={vi.fn()}>{child}</ConnectionGate>);
  expect(await first.findByText("Content is sent to ai.contoso.local with your personal key.")).toBeTruthy();
  first.unmount();

  const noKey = createConnectionStore(fakeData());
  await noKey.writePersonal({ ...own, apiKey: "" });
  render(<ConnectionGate store={noKey} onCancel={vi.fn()}>{child}</ConnectionGate>);
  expect(await screen.findByText("Content is sent to ai.contoso.local without a key (your personal setting).")).toBeTruthy();
});

test("a shared setting without a key says it is the organization's", async () => {
  const store = createConnectionStore(fakeData());
  await store.writeShared({ provider: "openai-compatible", model: "m", apiKey: "", baseUrl: "https://ai.contoso.local/v1" });
  render(<ConnectionGate store={store} onCancel={vi.fn()}>{child}</ConnectionGate>);
  fireEvent.click(await screen.findByRole("button", { name: "Use this setting and send" }));
  expect(await screen.findByText("Content is sent to ai.contoso.local without a key (the organization's shared setting).")).toBeTruthy();
});

test("a $ in the host is shown as it is", async () => {
  const store = createConnectionStore(fakeData());
  await store.writePersonal({ provider: "openai-compatible", model: "m", apiKey: "k", baseUrl: "https://a$'b.local/v1" });
  render(<ConnectionGate store={store} onCancel={vi.fn()}>{child}</ConnectionGate>);
  expect(await screen.findByText("Content is sent to a$'b.local with your personal key.")).toBeTruthy();
});

test("a double click confirms once", async () => {
  const store = createConnectionStore(fakeData());
  await store.writeShared(shared);
  const confirm = vi.spyOn(store, "confirm");
  render(<ConnectionGate store={store} onCancel={vi.fn()}>{child}</ConnectionGate>);
  const accept = await screen.findByRole("button", { name: "Use this setting and send" });
  fireEvent.click(accept);
  fireEvent.click(accept);
  expect(await screen.findByText("feature with shared")).toBeTruthy();
  expect(confirm).toHaveBeenCalledOnce();
});

test("the ready line keeps naming the provider for the hosted providers", async () => {
  render(<ConnectionGate store={await personalStore()} onCancel={vi.fn()}>{child}</ConnectionGate>);
  expect(await screen.findByText("Content is sent to OpenRouter with your personal key.")).toBeTruthy();
});

test("a re-render of the gate doesn't make the key form read the store again", async () => {
  const store = createConnectionStore(fakeData());
  const readPersonal = vi.spyOn(store, "readPersonal");
  const { rerender } = render(<ConnectionGate store={store} onCancel={vi.fn()}>{child}</ConnectionGate>);
  await screen.findByLabelText(/API key/);
  await waitFor(() => expect(readPersonal.mock.calls.length).toBeGreaterThan(0));
  const reads = readPersonal.mock.calls.length;
  rerender(<ConnectionGate store={store} onCancel={vi.fn()}>{child}</ConnectionGate>);
  rerender(<ConnectionGate store={store} onCancel={vi.fn()}>{child}</ConnectionGate>);
  await new Promise((r) => setTimeout(r, 0));
  expect(readPersonal).toHaveBeenCalledTimes(reads);
});

test("hostOf names a URL's host, and keeps an address it can't parse as it is", () => {
  expect(hostOf("https://ai.contoso.local:8443/v1")).toBe("ai.contoso.local:8443");
  expect(hostOf("not a url")).toBe("not a url");
});

test("framed: the key form and the confirmation sit in the frame, the feature does not", async () => {
  const empty = render(<ConnectionGate store={createConnectionStore(fakeData())} onCancel={vi.fn()} framed>{child}</ConnectionGate>);
  expect((await screen.findByLabelText(/API key/)).closest(".aic-frame")).not.toBeNull();
  empty.unmount();

  const store = createConnectionStore(fakeData());
  await store.writeShared(shared);
  const card = render(<ConnectionGate store={store} onCancel={vi.fn()} framed>{child}</ConnectionGate>);
  const accept = await screen.findByRole("button", { name: "Use this setting and send" });
  expect(accept.closest(".aic-frame")).not.toBeNull();
  fireEvent.click(accept);
  const feature = await screen.findByText("feature with shared");
  expect(feature.closest(".aic-frame")).toBeNull();
  expect(screen.getByText(/sent/i, { selector: ".aic-sent p" }).closest(".aic-frame-bar")).not.toBeNull();
  card.unmount();
});

test("unframed by default: the sidebar and other hosts keep their own margins", async () => {
  render(<ConnectionGate store={createConnectionStore(fakeData())} onCancel={vi.fn()}>{child}</ConnectionGate>);
  await screen.findByLabelText(/API key/);
  expect(document.querySelector(".aic-frame")).toBeNull();
});
