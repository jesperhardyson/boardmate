import { test, expect, vi, beforeEach } from "vitest";

// pageAdoUrls: a successful lookup is kept for the iframe; a failed one (null) is tried again on the next call.

const getServiceLocation = vi.fn<() => Promise<string>>();

vi.mock("azure-devops-extension-sdk", () => ({
  getHost: () => ({ isHosted: false, name: "DefaultCollection" }),
  getService: async () => ({ getServiceLocation }),
}));

const BASE = "https://ado.contoso.local/tfs/DefaultCollection";
const allFive = { ado: BASE, search: BASE, identity: BASE, extmgmt: BASE, analytics: BASE };

beforeEach(() => {
  vi.resetModules();
  getServiceLocation.mockReset();
});

test("a failed lookup is not kept: the next call tries again and gets the addresses", async () => {
  const { pageAdoUrls } = await import("./host");
  getServiceLocation.mockRejectedValueOnce(new Error("no service")).mockResolvedValue(`${BASE}/`);
  expect(await pageAdoUrls()).toBeNull();
  expect(await pageAdoUrls()).toEqual(allFive);
});

test("a successful lookup is kept for the iframe", async () => {
  const { pageAdoUrls } = await import("./host");
  getServiceLocation.mockResolvedValue(BASE);
  expect(await pageAdoUrls()).toEqual(allFive);
  expect(await pageAdoUrls()).toEqual(allFive);
  expect(getServiceLocation).toHaveBeenCalledTimes(1);
});
