import { test, expect, vi, beforeEach } from "vitest";

const getHost = vi.fn();
const getPageContext = vi.fn();
vi.mock("azure-devops-extension-sdk", () => ({ getHost: () => getHost(), getPageContext: () => getPageContext() }));

import { hostedOrgName, isHostedPage, pageEnvironment } from "./org-header";

// (A braced body: mockReset() returns the spy, and vitest would run a returned function as a teardown.)
beforeEach(() => {
  getHost.mockReset();
  getPageContext.mockReset();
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

test("isHostedPage is false (fail closed) when the host is missing, has no isHosted, or getHost throws", () => {
  getHost.mockReturnValue(undefined);
  expect(isHostedPage()).toBe(false);
  getHost.mockReturnValue({ name: "contoso" });
  expect(isHostedPage()).toBe(false);
  getHost.mockReturnValue({ name: "contoso", isHosted: "yes" });
  expect(isHostedPage()).toBe(false);
  getHost.mockImplementation(() => {
    throw new Error("SDK not initialized");
  });
  expect(isHostedPage()).toBe(false);
});

test("pageEnvironment: Services or Server with the host's name; Server and an empty name when the host can't be read", () => {
  getHost.mockReturnValue({ name: "contoso", isHosted: true });
  expect(pageEnvironment()).toEqual({ kind: "services", name: "contoso" });
  getHost.mockReturnValue({ name: "DefaultCollection", isHosted: false });
  expect(pageEnvironment()).toEqual({ kind: "server", name: "DefaultCollection" });
  getHost.mockReturnValue(undefined);
  expect(pageEnvironment()).toEqual({ kind: "server", name: "" });
  getHost.mockImplementation(() => {
    throw new Error("SDK not initialized");
  });
  expect(pageEnvironment()).toEqual({ kind: "server", name: "" });
});

// The work item form's older handshake sends host = { id, name, type } without isHosted (seen live on Services).
const formHost = { id: "x", name: "contoso", type: 4 };
const pageOn = (authority: string) => ({ webContext: { host: { authority, uri: `https://${authority}/contoso/`, hostType: 4 } } });

test("without isHosted, a page on dev.azure.com is Services (the work item form)", () => {
  getHost.mockReturnValue(formHost);
  getPageContext.mockReturnValue(pageOn("dev.azure.com"));
  expect(isHostedPage()).toBe(true);
  expect(hostedOrgName()).toBe("contoso");
  expect(pageEnvironment()).toEqual({ kind: "services", name: "contoso" });
  getPageContext.mockReturnValue(pageOn("contoso.visualstudio.com"));
  expect(isHostedPage()).toBe(true);
});

test("without isHosted, any other host, a trailing-dot host or no page context is Server", () => {
  getHost.mockReturnValue(formHost);
  for (const authority of ["ado.contoso.local", "dev.azure.com.", "dev.azure.com.evil.example", "localhost:8080"]) {
    getPageContext.mockReturnValue(pageOn(authority));
    expect(isHostedPage()).toBe(false);
    expect(hostedOrgName()).toBeUndefined();
  }
  getPageContext.mockReturnValue(undefined);
  expect(isHostedPage()).toBe(false);
  getPageContext.mockImplementation(() => {
    throw new Error("not ready");
  });
  expect(isHostedPage()).toBe(false);
});

test("an explicit isHosted wins over the page context", () => {
  getHost.mockReturnValue({ ...formHost, isHosted: false });
  getPageContext.mockReturnValue(pageOn("dev.azure.com"));
  expect(isHostedPage()).toBe(false);
});

