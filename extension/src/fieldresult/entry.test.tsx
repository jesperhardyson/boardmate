import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { screen } from "@testing-library/preact";
import { render } from "preact";

// The result dialog tells the host itself whether it loaded: the handshake must say so (loaded: false),
// otherwise the host already counts it as loaded and notifyLoadFailed has no effect.

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '<div id="root"></div>';
});

afterEach(() => {
  const root = document.getElementById("root");
  if (root) render(null, root);
  vi.doUnmock("azure-devops-extension-sdk");
});

test("the handshake leaves the load to the dialog, which reports a bad configuration as failed", async () => {
  const init = vi.fn((_options?: { loaded?: boolean }) => {});
  const notifyLoadFailed = vi.fn();
  const notifyLoadSucceeded = vi.fn();
  vi.doMock("azure-devops-extension-sdk", () => ({ init, ready: async () => {}, notifyLoadFailed, notifyLoadSucceeded, resize: vi.fn(), getConfiguration: () => ({}) }));
  await import("./index");
  await screen.findByRole("alert");
  expect(init).toHaveBeenCalledWith({ loaded: false });
  expect(notifyLoadFailed).toHaveBeenCalled();
  expect(notifyLoadSucceeded).not.toHaveBeenCalled();
});
