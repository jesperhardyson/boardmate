import { test, expect, vi, beforeEach, afterEach } from "vitest";

const init = vi.fn((_options?: { loaded?: boolean }) => {});
const ready = vi.fn(async () => {});

beforeEach(() => {
  vi.resetModules();
  init.mockClear();
  vi.doMock("azure-devops-extension-sdk", () => ({ init, ready }));
});

afterEach(() => {
  vi.doUnmock("azure-devops-extension-sdk");
});

test("by default the host is told the page loaded at the handshake", async () => {
  const { initSdk } = await import("./sdk-init");
  await initSdk();
  expect(init).toHaveBeenCalledTimes(1);
  expect(init.mock.calls[0]?.[0]?.loaded).not.toBe(false);
});

test("an entry that reports its own load: loaded false, so notifyLoadSucceeded/notifyLoadFailed decide", async () => {
  const { initSdk } = await import("./sdk-init");
  await initSdk({ reportsLoad: true });
  expect(init).toHaveBeenCalledWith({ loaded: false });
});

test("one handshake per iframe", async () => {
  const { initSdk } = await import("./sdk-init");
  await Promise.all([initSdk({ reportsLoad: true }), initSdk({ reportsLoad: true })]);
  expect(init).toHaveBeenCalledTimes(1);
});
