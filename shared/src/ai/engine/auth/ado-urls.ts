/** An ADO organization name: letters, digits and hyphens, not starting or ending with a hyphen, at most 50. */
export const ORG_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,48}[A-Za-z0-9]$|^[A-Za-z0-9]$/;

/**
 * The ADO addresses the engine calls. On Services they are the Microsoft hosts for one organization, built
 * per request from the org name that the request's token was verified against (connectionData); never from
 * configuration. On Server all five are the page's own collection URL (see adoUrlsForCollection).
 */
export interface AdoUrls {
  /** https://dev.azure.com/{org}: work items, wikis, repos, core, connectionData. */
  ado: string;
  /** https://almsearch.dev.azure.com/{org}: the Search API. */
  search: string;
  /** https://vssps.dev.azure.com/{org}: the identity API (people search). */
  identity: string;
  /** https://extmgmt.dev.azure.com/{org}: Extension Data (settings). dev.azure.com answers 400 for it. */
  extmgmt: string;
  /** https://analytics.dev.azure.com/{org}: Analytics OData (sprint history and flow metrics, vso.analytics). */
  analytics: string;
}

/** The five hosts for `orgName`. Throws on a name that fails ORG_NAME_PATTERN, so no URL is built from it. */
export function adoUrlsFor(orgName: string): AdoUrls {
  if (!ORG_NAME_PATTERN.test(orgName)) throw new Error("invalid organization name");
  const n = encodeURIComponent(orgName);
  return {
    ado: `https://dev.azure.com/${n}`,
    search: `https://almsearch.dev.azure.com/${n}`,
    identity: `https://vssps.dev.azure.com/${n}`,
    extmgmt: `https://extmgmt.dev.azure.com/${n}`,
    analytics: `https://analytics.dev.azure.com/${n}`,
  };
}

/** A Microsoft-hosted (ADO Services) host name: dev.azure.com, visualstudio.com or a subdomain of either. Case-insensitive. */
export function isServicesHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "dev.azure.com" || host.endsWith(".dev.azure.com") || host === "visualstudio.com" || host.endsWith(".visualstudio.com");
}

/**
 * The addresses for an ADO Server collection: Search, identities, Extension Data and Analytics all live under
 * the collection, so every field is the cleaned collection URL (origin + path, no trailing slash). `baseUrl`
 * must come from the SDK location service, never from a document or the model. Throws on anything that is
 * not a plain https (or http when `allowHttp`) URL (also a bare "?" or "#" and a host with a trailing dot), and
 * on the Services hosts, which must use adoUrlsFor.
 */
export function adoUrlsForCollection(baseUrl: string, opts: { allowHttp: boolean }): AdoUrls {
  // URL drops an empty query or fragment ("…/c?" has search ""), so check the raw text too.
  if (baseUrl.includes("?") || baseUrl.includes("#")) throw new Error("invalid collection URL");
  let u: URL;
  try {
    u = new URL(baseUrl);
  } catch {
    throw new Error("invalid collection URL");
  }
  const protocolOk = u.protocol === "https:" || (opts.allowHttp && u.protocol === "http:");
  const host = u.hostname.toLowerCase();
  // A trailing dot ("dev.azure.com.") is the same host to DNS; reject it outright so it can't dodge the check.
  const trailingDot = host.endsWith(".");
  if (!protocolOk || u.username || u.password || u.search || u.hash || trailingDot || isServicesHost(host)) {
    throw new Error("invalid collection URL");
  }
  const base = (u.origin + u.pathname).replace(/\/+$/, "");
  return { ado: base, search: base, identity: base, extmgmt: base, analytics: base };
}
