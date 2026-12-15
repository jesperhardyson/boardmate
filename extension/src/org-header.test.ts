import { test, expect, vi, beforeEach } from "vitest";

const getHost = vi.fn();
vi.mock("azure-devops-extension-sdk", () => ({ getHost: () => getHost() }));

import { hostedOrgName, isHostedPage } from "./org-header";

// (A braced body: mockReset() returns the spy, and vitest would run a returned function as a teardown.)
beforeEach(() => {
  getHost.mockReset();
});

test("hostedOrgName returns the organization name on ADO Services", () => {
  getHost.mockReturnValue({ name: "contoso", id: "x", type: 4, isHosted: true });
  expect(hostedOrgName()).toBe("contoso");
});

test("hostedOrgName is undefined for a Server collection, an empty name or a missing host", () => {
  getHost.mockReturnValue({ name: "DefaultCollection", isHosted: false });
  expect(hostedOrgName()).toBeUndefined();
  getHost.mockReturnValue({ name: "", isHosted: true });
  expect(hostedOrgName()).toBeUndefined();
  getHost.mockReturnValue(undefined);
  expect(hostedOrgName()).toBeUndefined();
});

test("hostedOrgName is undefined when getHost throws", () => {
  getHost.mockImplementation(() => {
    throw new Error("SDK not initialized");
  });
  expect(hostedOrgName()).toBeUndefined();
});

test("isHostedPage is true on ADO Services and false on Server", () => {
  getHost.mockReturnValue({ name: "contoso", isHosted: true });
  expect(isHostedPage()).toBe(true);
  getHost.mockReturnValue({ name: "DefaultCollection", isHosted: false });
  expect(isHostedPage()).toBe(false);
});

test("isHostedPage falls back to true when the host is missing or getHost throws", () => {
  getHost.mockReturnValue(undefined);
  expect(isHostedPage()).toBe(true);
  getHost.mockImplementation(() => {
    throw new Error("SDK not initialized");
  });
  expect(isHostedPage()).toBe(true);
});
