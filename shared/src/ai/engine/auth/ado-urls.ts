/** An ADO organization name: letters, digits and hyphens, not starting or ending with a hyphen, at most 50. */
export const ORG_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,48}[A-Za-z0-9]$|^[A-Za-z0-9]$/;

/**
 * The ADO hosts for one organization (ADO Services). Built per request from the org name that the
 * request's token was verified against (connectionData); never from configuration.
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
