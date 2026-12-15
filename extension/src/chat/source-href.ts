import type { SourceRef } from "@boardmate/shared";

// Re-exported for the callers; it lives next to orgHeader() so both share the SDK chunk.
export { hostedOrgName, isHostedPage } from "../org-header";

// Small module of its own: the chat's source chips (lazy) and the field panel's "Based on" (lazy) share the check.

const LEARN_BASE = "https://learn.microsoft.com/";

/** The parsed URL if it is under `base`: same origin (scheme, host, port), no credentials, and the resolved path
 * (dot segments already removed by URL) starts with the base path plus "/", so a sibling that only shares a prefix
 * (`/tfs/DefaultCollection` vs `/tfs/Default`) doesn't count. */
function under(url: URL, base: string | false | undefined | ""): boolean {
  if (!base) return false;
  let b: URL;
  try {
    b = new URL(base);
  } catch {
    return false;
  }
  if (url.username || url.password || url.origin !== b.origin) return false;
  return url.pathname.startsWith(`${b.pathname.replace(/\/+$/, "")}/`);
}

/**
 * The link target (the normalized URL) if the URL is allowed for the source's kind, otherwise undefined.
 * - msdocs: under https://learn.microsoft.com/.
 * - wiki and repo: under `orgUrl` (the iframe's ADO root), or under the engine's base
 *   `https://dev.azure.com/{hostName}/` (the engine builds its ADO URLs from the org name). The second
 *   form matters for legacy `{org}.visualstudio.com` orgs, where orgUrl is the visualstudio.com address.
 * - On a Server page (`isHosted` false) the dev.azure.com base is never used; only `orgUrl` (the collection URL) counts.
 * Without orgUrl and hostName (the ADO address not determined) wiki and repo are never linked.
 * "Under" is checked on the parsed URL (see under()), never on the raw text, so "/../" can't climb out.
 */
export function sourceHref(
  source: SourceRef,
  orgUrl: string | undefined,
  hostName: string | undefined,
  isHosted: boolean,
): string | undefined {
  let url: URL;
  try {
    url = new URL(source.url);
  } catch {
    return undefined;
  }
  if (source.kind === "msdocs") return under(url, LEARN_BASE) ? url.href : undefined;
  const bases = [orgUrl, isHosted && hostName && `https://dev.azure.com/${encodeURIComponent(hostName)}`];
  return bases.some((b) => under(url, b)) ? url.href : undefined;
}
