import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { ADO_API_VERSION } from "@boardmate/shared";
import { adoHandlers } from "./ado-access";
import { t } from "../i18n/en-chat-lazy";

// Load errors are logged with the original error (debugging); silence the console in the tests.
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

// Final review K1: the cards' ADO calls go to the address from the location service,
// and without an address (ADO Server where it couldn't be resolved) nothing is sent.

const okFetch = () =>
  vi.fn(async (_url: string, init?: RequestInit) =>
    ({ ok: true, status: 200, json: async () => (init?.method ? {} : { id: 5, rev: 3, fields: { "System.State": "Active" } }) }) as unknown as Response,
  );

test("Server without a resolved address: reading, field writes and linking send NOTHING and give the message", async () => {
  const fetchFn = okFetch();
  const h = adoHandlers({ baseUrl: async () => undefined, projectId: "p", getToken: async () => "tok", fetchFn: fetchFn as unknown as typeof fetch });
  const msg = t("chat.noAdoUrl");
  expect(msg).toBe("Couldn't determine the Azure DevOps address — nothing was read or written.");
  await expect(h.onReadCurrent(5, "System.State")).rejects.toThrow(msg);
  await expect(h.onApproveProposal({ workItemId: 5, field: "System.State", newValue: "Closed" })).rejects.toThrow(msg);
  await expect(h.onApplyLink({ sourceId: 5, targetId: 6, type: "related", action: "add" })).rejects.toThrow(msg);
  expect(fetchFn).not.toHaveBeenCalled();
});

test("Server with a collection URL: the calls go there (not dev.azure.com)", async () => {
  const fetchFn = okFetch();
  const h = adoHandlers({
    baseUrl: async () => "https://ado.contoso.local/tfs/DefaultCollection",
    projectId: "p 1",
    getToken: async () => "tok",
    fetchFn: fetchFn as unknown as typeof fetch,
  });
  expect(await h.onReadCurrent(5, "System.State")).toEqual({ value: "Active", rev: 3 });
  expect(fetchFn.mock.calls[0]![0]).toBe(
    `https://ado.contoso.local/tfs/DefaultCollection/p%201/_apis/wit/workitems/5?fields=System.State&api-version=${ADO_API_VERSION}`,
  );
  await h.onApproveProposal({ workItemId: 5, field: "System.State", newValue: "Closed", rev: 3 });
  expect(fetchFn.mock.calls.every(([u]) => String(u).startsWith("https://ado.contoso.local/tfs/DefaultCollection/"))).toBe(true);
});

test("the address is resolved per call (a successful resolution after a failure is used)", async () => {
  const fetchFn = okFetch();
  const baseUrl = vi.fn<() => Promise<string | undefined>>().mockResolvedValueOnce(undefined).mockResolvedValue("https://a");
  const h = adoHandlers({ baseUrl, projectId: "p", getToken: async () => "tok", fetchFn: fetchFn as unknown as typeof fetch });
  await expect(h.onReadCurrent(5, "System.State")).rejects.toThrow();
  await h.onReadCurrent(5, "System.State");
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

// --- R9: the writer (remote-field-writer) is loaded lazily, once ---

const BASE = { baseUrl: async () => "https://a", projectId: "p", getToken: async () => "tok" };

test("a lazy writer that can't load: Apply, reading and linking are rejected with the Reload error and no call is made", async () => {
  const fetchFn = okFetch();
  const loadWriter = vi.fn(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module")));
  const h = adoHandlers({ ...BASE, fetchFn: fetchFn as unknown as typeof fetch, loadWriter });
  const msg = t("chat.writerLoadFailed");
  expect(msg).toContain("Reload the page and try again");
  const approve = h.onApproveProposal({ workItemId: 5, field: "System.State", newValue: "Closed" });
  await expect(approve).rejects.toBeInstanceOf(Error);
  await expect(approve).rejects.toThrow(msg);
  await expect(h.onReadCurrent(5, "System.State")).rejects.toThrow(msg);
  await expect(h.onApplyLink({ sourceId: 5, targetId: 6, type: "related", action: "add" })).rejects.toThrow(msg);
  expect(fetchFn).not.toHaveBeenCalled();
});

test("the writer loads once and is reused; a load error can be retried", async () => {
  const fetchFn = okFetch();
  const real = await import("../api/remote-field-writer");
  const loadWriter = vi.fn<() => Promise<typeof real>>().mockRejectedValueOnce(new Error("network")).mockResolvedValue(real);
  const h = adoHandlers({ ...BASE, fetchFn: fetchFn as unknown as typeof fetch, loadWriter });
  await expect(h.onReadCurrent(5, "System.State")).rejects.toThrow(t("chat.writerLoadFailed"));
  expect(await h.onReadCurrent(5, "System.State")).toEqual({ value: "Active", rev: 3 });
  await h.onReadCurrent(5, "System.State");
  expect(loadWriter).toHaveBeenCalledTimes(2);
});

test("a field card whose read on display can't load the writer shows the read error", async () => {
  const { render, screen } = await import("@testing-library/preact");
  const { FieldProposalCard } = await import("../chat/FieldProposalCard");
  const h = adoHandlers({ ...BASE, loadWriter: () => Promise.reject(new Error("chunk")) });
  render(
    <FieldProposalCard
      proposal={{ workItemId: 5, field: "System.State", newValue: "Closed", allowed: ["Active", "Closed"] }}
      status="idle"
      error={null}
      renderRef={(id, key) => <span key={key}>#{id}</span>}
      onApprove={vi.fn()}
      onReject={vi.fn()}
      onReadCurrent={h.onReadCurrent}
    />,
  );
  expect(await screen.findByText(t("chat.currentFailed"))).toBeTruthy();
});

test("load errors for the writer are logged with the original error (debugging ESM chunks)"
, async () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  const boom = new TypeError("Failed to fetch dynamically imported module");
  const h = adoHandlers({
    baseUrl: async () => "https://ado.example/org",
    projectId: "p1",
    getToken: async () => "tok",
    loadWriter: () => Promise.reject(boom),
  });
  await expect(h.onApproveProposal({ workItemId: 1, field: "System.Title", newValue: "x" })).rejects.toThrow();
  expect(spy.mock.calls.some((c) => c.includes(boom))).toBe(true);
  spy.mockRestore();
});
