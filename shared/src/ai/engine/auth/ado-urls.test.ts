import { test, expect } from "vitest";
import { adoUrlsForCollection } from "./ado-urls";

test("adoUrlsForCollection uses the cleaned collection URL for every field", () => {
  const base = "https://ado.contoso.local/tfs/DefaultCollection";
  expect(adoUrlsForCollection(`${base}/`, { allowHttp: false })).toEqual({
    ado: base,
    search: base,
    identity: base,
    extmgmt: base,
    analytics: base,
  });
});

test("adoUrlsForCollection keeps http only when allowed", () => {
  const url = "http://ado.local/DefaultCollection";
  expect(adoUrlsForCollection(url, { allowHttp: true }).ado).toBe(url);
  expect(() => adoUrlsForCollection(url, { allowHttp: false })).toThrow("invalid collection URL");
});

test.each([
  "https://u:p@ado.local/c",
  "https://ado.local/c?x=1",
  "https://ado.local/c#a",
  "ftp://ado.local/c",
  "https://dev.azure.com/contoso",
  "https://contoso.visualstudio.com",
  "https://visualstudio.com/c",
  "https://almsearch.dev.azure.com/contoso",
  "https://dev.azure.com./contoso",
  "https://contoso.visualstudio.com./c",
  "https://ado.local./c",
  "https://ado.local/c?",
  "https://ado.local/c#",
  "not a url",
])("adoUrlsForCollection rejects %s", (url) => {
  expect(() => adoUrlsForCollection(url, { allowHttp: true })).toThrow("invalid collection URL");
});

test.each([
  ["https://[::1]/tfs/DefaultCollection", { allowHttp: false }, "https://[::1]/tfs/DefaultCollection"],
  ["https://[2001:db8::1]:8443/tfs/C/", { allowHttp: false }, "https://[2001:db8::1]:8443/tfs/C"],
  ["https://ADO.Contoso.LOCAL/tfs/DefaultCollection", { allowHttp: false }, "https://ado.contoso.local/tfs/DefaultCollection"],
  ["https://ado.local:8443/tfs/C", { allowHttp: false }, "https://ado.local:8443/tfs/C"],
  ["http://ado.local:8080/tfs/C", { allowHttp: true }, "http://ado.local:8080/tfs/C"],
])("adoUrlsForCollection accepts %s", (url, opts, expected) => {
  expect(adoUrlsForCollection(url, opts).ado).toBe(expected);
});

test("isServicesHost: the Microsoft hosts (any case), not a Server host", async () => {
  const { isServicesHost } = await import("./ado-urls");
  for (const h of ["dev.azure.com", "DEV.azure.com", "almsearch.dev.azure.com", "visualstudio.com", "contoso.visualstudio.com"]) {
    expect(isServicesHost(h), h).toBe(true);
  }
  for (const h of ["ado.local", "dev.azure.com.evil.example", "notdev.azure.com", "[::1]"]) {
    expect(isServicesHost(h), h).toBe(false);
  }
});
