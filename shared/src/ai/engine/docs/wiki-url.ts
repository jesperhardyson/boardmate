// A wiki link the user pasted in the chat → the page get_doc reads (Microsoft's MCP server parses the same two forms):
//   https://dev.azure.com/{org}/{project}/_wiki/wikis/{wiki}?pagePath=/A/B
//   https://dev.azure.com/{org}/{project}/_wiki/wikis/{wiki}/{pageId}/Title
// ({org}.visualstudio.com/[DefaultCollection/]{project}/… too). Only the caller's organization and the current
// project are accepted; the URL is never fetched — WikiSource.resolveUrl reads the page with the project-scoped API.

export type WikiUrlTarget = { wiki: string; pagePath: string } | { wiki: string; pageId: number };

export type WikiUrlResult = { ok: true; target: WikiUrlTarget } | { ok: false; error: string };

export interface WikiUrlScope {
  /** The caller's organization URL (caller.ado.ado, https://dev.azure.com/{org}). */
  adoBaseUrl: string;
  projectId: string;
  projectName?: string;
}

const PATH_MAX = 2000;

const fail = (error: string): WikiUrlResult => ({ ok: false, error });
const NOT_WIKI = fail("not an Azure DevOps wiki page link — use a link to a page in this project's wiki, or search_docs");
const OTHER_ORG = fail("the link is to another organization's wiki — only this project's wiki can be read");
const OTHER_PROJECT = fail("the link is to another project's wiki — only this project's wiki can be read");

function decode(s: string): string | null {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

/** The organization name and the path segments after it, or null for a host that is not Azure DevOps. */
function orgAndRest(url: URL): { org: string; rest: string[] } | null {
  const segments = url.pathname.split("/").filter(Boolean);
  const host = url.hostname.toLowerCase();
  if (host === "dev.azure.com") return segments.length > 0 ? { org: segments[0]!, rest: segments.slice(1) } : null;
  const vs = /^([a-z0-9][a-z0-9-]*)\.visualstudio\.com$/.exec(host);
  if (!vs) return null;
  const rest = segments[0]?.toLowerCase() === "defaultcollection" ? segments.slice(1) : segments;
  return { org: vs[1]!, rest };
}

export function parseWikiUrl(raw: string, here: WikiUrlScope): WikiUrlResult {
  let url: URL;
  let base: URL;
  try {
    url = new URL(raw.trim());
    base = new URL(here.adoBaseUrl);
  } catch {
    return NOT_WIKI;
  }
  if (url.protocol !== "https:" || url.username || url.password) return NOT_WIKI;
  const link = orgAndRest(url);
  const mine = orgAndRest(base);
  if (!link || !mine) return NOT_WIKI;
  if (link.org.toLowerCase() !== mine.org.toLowerCase()) return OTHER_ORG;

  const [project, wikiPart, wikisPart, wikiSeg, idSeg] = link.rest;
  if (!project || wikiPart?.toLowerCase() !== "_wiki" || wikisPart?.toLowerCase() !== "wikis" || !wikiSeg) return NOT_WIKI;
  const projectName = decode(project)?.toLowerCase();
  const isHere =
    projectName !== undefined &&
    (projectName === here.projectId.toLowerCase() || (!!here.projectName && projectName === here.projectName.toLowerCase()));
  if (!isHere) return OTHER_PROJECT;
  const wiki = decode(wikiSeg);
  if (!wiki) return NOT_WIKI;

  if (idSeg !== undefined) {
    if (!/^\d{1,9}$/.test(idSeg) || Number(idSeg) <= 0) return NOT_WIKI;
    return { ok: true, target: { wiki, pageId: Number(idSeg) } };
  }
  const pagePath = url.searchParams.get("pagePath")?.trim();
  if (!pagePath || pagePath.length > PATH_MAX) return NOT_WIKI;
  const path = pagePath.startsWith("/") ? pagePath : `/${pagePath}`;
  if (path === "/" || path.split("/").includes("..")) return NOT_WIKI;
  return { ok: true, target: { wiki, pagePath: path } };
}
