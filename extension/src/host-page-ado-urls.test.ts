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
