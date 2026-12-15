import { test, expect } from "vitest";
import { parseWikiUrl } from "./wiki-url";

const COLL = "https://ado.local/tfs/DefaultCollection";
const scope = (adoBaseUrl: string) => ({ adoBaseUrl, projectId: "11111111-1111-1111-1111-111111111111", projectName: "Proj" });

test("Services forms keep working", () => {
  const s = scope("https://dev.azure.com/contoso");
  expect(parseWikiUrl("https://dev.azure.com/contoso/Proj/_wiki/wikis/Proj.wiki?pagePath=/A", s)).toEqual({
    ok: true,
    target: { wiki: "Proj.wiki", pagePath: "/A" },
  });
  expect(parseWikiUrl("https://dev.azure.com/fabrikam/Proj/_wiki/wikis/W?pagePath=/A", s)).toMatchObject({ ok: false });
  expect(parseWikiUrl("http://dev.azure.com/contoso/Proj/_wiki/wikis/W?pagePath=/A", s)).toMatchObject({ ok: false });
});

test("a link under a Server collection with a virtual directory is accepted", () => {
  expect(parseWikiUrl(`${COLL}/Proj/_wiki/wikis/Proj.wiki?pagePath=/A`, scope(COLL))).toEqual({
    ok: true,
    target: { wiki: "Proj.wiki", pagePath: "/A" },
  });
  expect(parseWikiUrl(`${COLL}/Proj/_wiki/wikis/Proj.wiki/7/Title`, scope(COLL))).toEqual({
    ok: true,
    target: { wiki: "Proj.wiki", pageId: 7 },
  });
  // Host and path are case-insensitive.
  expect(parseWikiUrl("https://ADO.local/TFS/defaultcollection/Proj/_wiki/wikis/W?pagePath=/A", scope(COLL))).toMatchObject({ ok: true });
});

test("a link to another host or collection is another organization", () => {
  const link = `${COLL}/Proj/_wiki/wikis/Proj.wiki?pagePath=/A`;
  const other = parseWikiUrl(link, scope("https://other.local/tfs/DefaultCollection"));
  expect(other).toMatchObject({ ok: false, error: expect.stringContaining("another organization") });
  expect(parseWikiUrl("https://ado.local/tfs/Other/Proj/_wiki/wikis/W?pagePath=/A", scope(COLL))).toMatchObject({
    ok: false,
    error: expect.stringContaining("another organization"),
  });
  // A path that only shares a prefix with the base path is not under it.
  expect(parseWikiUrl("https://ado.local/tfs/DefaultCollection2/Proj/_wiki/wikis/W?pagePath=/A", scope(COLL))).toMatchObject({ ok: false });
  // Another port is another origin.
  expect(parseWikiUrl("https://ado.local:8443/tfs/DefaultCollection/Proj/_wiki/wikis/W?pagePath=/A", scope(COLL))).toMatchObject({ ok: false });
});

test("a link to another project under the collection is refused", () => {
  expect(parseWikiUrl(`${COLL}/Else/_wiki/wikis/W?pagePath=/A`, scope(COLL))).toMatchObject({
    ok: false,
    error: expect.stringContaining("another project"),
  });
});

test("http links are accepted only when the base is http on the same origin", () => {
  const httpColl = "http://ado.local/tfs/DefaultCollection";
  expect(parseWikiUrl(`${httpColl}/Proj/_wiki/wikis/W?pagePath=/A`, scope(httpColl))).toMatchObject({ ok: true });
  expect(parseWikiUrl(`${httpColl}/Proj/_wiki/wikis/W?pagePath=/A`, scope(COLL))).toMatchObject({ ok: false });
  expect(parseWikiUrl(`${COLL}/Proj/_wiki/wikis/W?pagePath=/A`, scope(httpColl))).toMatchObject({ ok: false });
  expect(parseWikiUrl("http://dev.azure.com/contoso/Proj/_wiki/wikis/W?pagePath=/A", scope(httpColl))).toMatchObject({ ok: false });
});

test("credentials in a link are refused", () => {
  expect(parseWikiUrl("https://u:p@ado.local/tfs/DefaultCollection/Proj/_wiki/wikis/W?pagePath=/A", scope(COLL))).toMatchObject({ ok: false });
});

test("a Services host is never treated as a Server collection base", () => {
  // A base on a Services host that orgAndRest can't parse (no org segment) must not fall through to the Server branch.
  for (const base of ["https://dev.azure.com/", "https://almsearch.dev.azure.com/contoso", "https://visualstudio.com/c"]) {
    expect(parseWikiUrl(`${base.replace(/\/$/, "")}/Proj/_wiki/wikis/W?pagePath=/A`, scope(base)), base).toMatchObject({ ok: false });
  }
});
