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
