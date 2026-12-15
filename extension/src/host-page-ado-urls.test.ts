import { test, expect, vi, beforeEach, afterEach } from "vitest";

// pageAdoUrls / adoOrgBaseUrl: a successful lookup is kept for the iframe; a failed one is remembered for
// FAILED_LOOKUP_BACKOFF_MS (so rapid callers don't hammer the SDK) and then tried again.

const getServiceLocation = vi.fn<() => Promise<string>>();

vi.mock("azure-devops-extension-sdk", () => ({
  getHost: () => ({ isHosted: false, name: "DefaultCollection" }),
  getService: async () => ({ getServiceLocation }),
}));

const BASE = "https://ado.contoso.local/tfs/DefaultCollection";
const allFive = { ado: BASE, search: BASE, identity: BASE, extmgmt: BASE, analytics: BASE };

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  getServiceLocation.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

test("a failed lookup is remembered for the back-off, then the next call tries again", async () => {
  const { pageAdoUrls, FAILED_LOOKUP_BACKOFF_MS } = await import("./host");
  expect(FAILED_LOOKUP_BACKOFF_MS).toBe(2000);
  getServiceLocation.mockRejectedValueOnce(new Error("no service")).mockResolvedValue(`${BASE}/`);
  expect(await pageAdoUrls()).toBeNull();
  expect(await pageAdoUrls()).toBeNull();
  await vi.advanceTimersByTimeAsync(FAILED_LOOKUP_BACKOFF_MS - 1);
  expect(await pageAdoUrls()).toBeNull();
  expect(getServiceLocation).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(await pageAdoUrls()).toEqual(allFive);
  expect(getServiceLocation).toHaveBeenCalledTimes(2);
});

test("adoOrgBaseUrl remembers a failure for the back-off, then looks up again", async () => {
  const { adoOrgBaseUrl, FAILED_LOOKUP_BACKOFF_MS } = await import("./host");
  getServiceLocation.mockRejectedValueOnce(new Error("no service")).mockResolvedValue(BASE);
  expect(await adoOrgBaseUrl()).toBeUndefined();
  expect(await adoOrgBaseUrl()).toBeUndefined();
  expect(getServiceLocation).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(FAILED_LOOKUP_BACKOFF_MS);
  expect(await adoOrgBaseUrl()).toBe(BASE);
  expect(await adoOrgBaseUrl()).toBe(BASE);
  expect(getServiceLocation).toHaveBeenCalledTimes(2);
});

test("a successful lookup is kept for the iframe", async () => {
  const { pageAdoUrls } = await import("./host");
  getServiceLocation.mockResolvedValue(BASE);
  expect(await pageAdoUrls()).toEqual(allFive);
  expect(await pageAdoUrls()).toEqual(allFive);
  expect(getServiceLocation).toHaveBeenCalledTimes(1);
});

test("a location lookup that never answers times out, counts as a failure and is tried again after the back-off", async () => {
  const { adoOrgBaseUrl, pageAdoUrls, LOCATION_LOOKUP_TIMEOUT_MS, FAILED_LOOKUP_BACKOFF_MS } = await import("./host");
  expect(LOCATION_LOOKUP_TIMEOUT_MS).toBe(10_000);
  getServiceLocation.mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(BASE);
  const first = adoOrgBaseUrl();
  const urls = pageAdoUrls();
  await vi.advanceTimersByTimeAsync(LOCATION_LOOKUP_TIMEOUT_MS);
  expect(await first).toBeUndefined();
  expect(await urls).toBeNull();
  await vi.advanceTimersByTimeAsync(FAILED_LOOKUP_BACKOFF_MS);
  expect(await adoOrgBaseUrl()).toBe(BASE);
  expect(await pageAdoUrls()).toEqual(allFive);
});

test("keepIfFound: a rejected lookup is cleared after the back-off without an unhandled rejection", async () => {
  const { keepIfFound, FAILED_LOOKUP_BACKOFF_MS } = await import("./host");
  const clear = vi.fn();
  const failing = Promise.reject(new Error("boom"));
  const kept = keepIfFound(failing, () => false, clear);
  await expect(kept).rejects.toThrow("boom");
  await vi.advanceTimersByTimeAsync(FAILED_LOOKUP_BACKOFF_MS - 1);
  expect(clear).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(clear).toHaveBeenCalledWith(failing);
});

test("keepIfFound: a rejection nobody awaits is not reported as unhandled", async () => {
  const { keepIfFound } = await import("./host");
  vi.useRealTimers(); // Node reports unhandled rejections between macrotasks
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  try {
    keepIfFound(Promise.reject(new Error("boom")), () => false, () => {});
    await new Promise((r) => setTimeout(r, 10));
    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off("unhandledRejection", unhandled);
  }
});

test("adoOrgBaseUrlAtMount: a first failure is tried once more after the back-off", async () => {
  const { adoOrgBaseUrlAtMount, FAILED_LOOKUP_BACKOFF_MS } = await import("./host");
  getServiceLocation.mockRejectedValueOnce(new Error("no service")).mockResolvedValue(BASE);
  const url = adoOrgBaseUrlAtMount();
  await vi.advanceTimersByTimeAsync(FAILED_LOOKUP_BACKOFF_MS);
  expect(await url).toBe(BASE);
  expect(getServiceLocation).toHaveBeenCalledTimes(2);
});

test("adoOrgBaseUrlAtMount: two failures in a row give undefined", async () => {
  const { adoOrgBaseUrlAtMount, FAILED_LOOKUP_BACKOFF_MS } = await import("./host");
  getServiceLocation.mockRejectedValue(new Error("no service"));
  const url = adoOrgBaseUrlAtMount();
  await vi.advanceTimersByTimeAsync(FAILED_LOOKUP_BACKOFF_MS);
  expect(await url).toBeUndefined();
  expect(getServiceLocation).toHaveBeenCalledTimes(2);
});
