import { test, expect, vi, beforeEach } from "vitest";
import type { SourceRef } from "@boardmate/shared";

const getHost = vi.fn();
vi.mock("azure-devops-extension-sdk", () => ({ getHost: () => getHost() }));

import { hostedOrgName, sourceHref } from "./source-href";

// (A braced body: mockReset() returns the spy, and vitest would run a returned function as a teardown.)
beforeEach(() => {
  getHost.mockReset();
});

const wiki = (url: string): SourceRef => ({ key: "s00000001", kind: "wiki", title: "Release", url });
const repo = (url: string): SourceRef => ({ key: "s00000002", kind: "repo", title: "README.md", url });
const LEGACY = "https://contoso.visualstudio.com";

test("a wiki source at https://dev.azure.com/contoso/... is linked when orgUrl is https://contoso.visualstudio.com", () => {
  const url = "https://dev.azure.com/contoso/proj/_wiki/wikis/W/1/Release";
  expect(sourceHref(wiki(url), LEGACY, "contoso", true)).toBe(url);
  const code = "https://dev.azure.com/contoso/proj/_git/app?path=/README.md";
  expect(sourceHref(repo(code), LEGACY, "contoso", true)).toBe(code);
  // The orgUrl form itself is still linked.
  expect(sourceHref(wiki(`${LEGACY}/proj/_wiki/wikis/W/1/Release`), LEGACY, "contoso", true)).toBe(`${LEGACY}/proj/_wiki/wikis/W/1/Release`);
});

test("the engine's base is built from the encoded host name, like the engine builds it", () => {
  const url = "https://dev.azure.com/My%20Org/proj/_wiki/x";
  expect(sourceHref(wiki(url), undefined, "My Org", true)).toBe(url);
});

test("a source for another org is not linked", () => {
  const cases: [SourceRef, string | undefined, string | undefined][] = [
    [wiki("https://dev.azure.com/fabrikam/proj/_wiki/x"), LEGACY, "contoso"],
    // A prefix of another org's name doesn't count (the slash after the name is required).
    [wiki("https://dev.azure.com/contoso-evil/proj/_wiki/x"), LEGACY, "contoso"],
    [wiki("https://dev.azure.com/contosoevil/proj/_wiki/x"), LEGACY, "contoso"],
    [repo("https://fabrikam.visualstudio.com/proj/_git/app"), LEGACY, "contoso"],
    [wiki("https://contoso.visualstudio.com.evil.example/x"), LEGACY, "contoso"],
    // Without a host name only orgUrl counts (for example ADO Server).
    [wiki("https://dev.azure.com/contoso/proj/_wiki/x"), LEGACY, undefined],
    [wiki("https://dev.azure.com/contoso/proj/_wiki/x"), undefined, undefined],
    [wiki("https://dev.azure.com/contoso/proj/_wiki/x"), LEGACY, ""],
    // An msdocs URL for a wiki source and an ADO URL for an msdocs source don't count.
    [wiki("https://learn.microsoft.com/x"), LEGACY, "contoso"],
    [{ ...wiki("https://dev.azure.com/contoso/x"), kind: "msdocs" }, LEGACY, "contoso"],
  ];
  for (const [source, orgUrl, hostName] of cases) {
    expect(sourceHref(source, orgUrl, hostName, true), `${source.url} (${hostName})`).toBeUndefined();
  }
});

test("msdocs sources are linked under learn.microsoft.com only", () => {
  const learn: SourceRef = { key: "s3", kind: "msdocs", title: "Sprints", url: "https://learn.microsoft.com/en-us/x" };
  expect(sourceHref(learn, undefined, "contoso", true)).toBe(learn.url);
  expect(sourceHref({ ...learn, url: "https://learn.microsoft.com.evil.example/x" }, LEGACY, "contoso", true)).toBeUndefined();
});

test("hostedOrgName: the host name on ADO Services only (never a Server collection name)", () => {
  getHost.mockReturnValue({ name: "contoso", isHosted: true });
  expect(hostedOrgName()).toBe("contoso");
  getHost.mockReturnValue({ name: "DefaultCollection", isHosted: false });
  expect(hostedOrgName()).toBeUndefined();
  getHost.mockReturnValue({ name: "", isHosted: true });
  expect(hostedOrgName()).toBeUndefined();
  getHost.mockReturnValue(undefined);
  expect(hostedOrgName()).toBeUndefined();
  getHost.mockImplementation(() => {
    throw new Error("SDK not initialized");
  });
  expect(hostedOrgName()).toBeUndefined();
});

test("on a Server page the dev.azure.com base is never linked, only the collection URL", () => {
  const COLL = "https://ado.local/tfs/DefaultCollection";
  const own = `${COLL}/Proj/_wiki/wikis/W/1/Release`;
  expect(sourceHref(wiki(own), COLL, undefined, false)).toBe(own);
  // Even with a host name passed, a dev.azure.com URL is not linked when the page is not hosted.
  expect(sourceHref(wiki("https://dev.azure.com/DefaultCollection/Proj/_wiki/x"), COLL, "DefaultCollection", false)).toBeUndefined();
  expect(sourceHref(repo("https://dev.azure.com/contoso/proj/_git/app"), COLL, "contoso", false)).toBeUndefined();
  expect(sourceHref(wiki("https://other.local/tfs/DefaultCollection/Proj/_wiki/x"), COLL, undefined, false)).toBeUndefined();
});

test("a dot segment that climbs out of the collection or org is not linked", () => {
  const COLL = "https://ado.local/tfs/DefaultCollection";
  for (const url of [
    `${COLL}/../Other/Proj/_wiki/x`,
    `${COLL}/%2e%2e/Other/Proj/_wiki/x`,
    `${COLL}/Proj/../../Other/_git/app`,
  ]) {
    expect(sourceHref(wiki(url), COLL, undefined, false), url).toBeUndefined();
  }
  expect(sourceHref(wiki("https://dev.azure.com/contoso/../fabrikam/proj/_wiki/x"), undefined, "contoso", true)).toBeUndefined();
});

test("a sibling collection that only shares a prefix is not linked", () => {
  const url = "https://ado.local/tfs/DefaultCollection/Proj/_wiki/x";
  expect(sourceHref(wiki(url), "https://ado.local/tfs/Default", undefined, false)).toBeUndefined();
});

test("the link is the normalized URL, and host case does not matter", () => {
  const COLL = "https://ado.local/tfs/DefaultCollection";
  expect(sourceHref(wiki("https://ADO.local/tfs/DefaultCollection/Proj/./_wiki/x"), COLL, undefined, false)).toBe(
    "https://ado.local/tfs/DefaultCollection/Proj/_wiki/x",
  );
});

test("another scheme or port on the same host is not linked; a source URL that can't be parsed is not linked", () => {
  const COLL = "https://ado.local/tfs/DefaultCollection";
  expect(sourceHref(wiki("http://ado.local/tfs/DefaultCollection/Proj/_wiki/x"), COLL, undefined, false)).toBeUndefined();
  expect(sourceHref(wiki("https://ado.local:8443/tfs/DefaultCollection/Proj/_wiki/x"), COLL, undefined, false)).toBeUndefined();
  expect(sourceHref(wiki("not a url"), COLL, undefined, false)).toBeUndefined();
  expect(sourceHref(wiki("javascript:alert(1)//https://ado.local/tfs/DefaultCollection/"), COLL, undefined, false)).toBeUndefined();
});
