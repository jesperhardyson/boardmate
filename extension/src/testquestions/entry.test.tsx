import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { waitFor } from "@testing-library/preact";
import { render } from "preact";

// The test questions dialog tells the host itself whether it loaded: the handshake must say so (loaded: false),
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

test("the handshake leaves the load to the dialog, which reports it loaded", async () => {
  const init = vi.fn((_options?: { loaded?: boolean }) => {});
  const notifyLoadSucceeded = vi.fn();
  vi.doMock("azure-devops-extension-sdk", () => ({
    init,
    ready: async () => {},
    notifyLoadFailed: vi.fn(),
    notifyLoadSucceeded,
    resize: vi.fn(),
    getConfiguration: () => ({ projectId: "p1" }),
  }));
  await import("./index");
  await waitFor(() => expect(notifyLoadSucceeded).toHaveBeenCalled());
  expect(init).toHaveBeenCalledWith({ loaded: false });
});
