import type { SourceRef } from "@boardmate/shared";

// Re-exported for the callers; it lives next to orgHeader() so both share the SDK chunk.
export { hostedOrgName, isHostedPage } from "../org-header";

// Small module of its own: the chat's source chips (lazy) and the field panel's "Based on" (lazy) share the check.

const LEARN_PREFIX = "https://learn.microsoft.com/";

/**
 * The link target if the URL is allowed for the source's kind, otherwise undefined.
 * - msdocs: under https://learn.microsoft.com/.
 * - wiki and repo: under `orgUrl` (the iframe's ADO root), or under the engine's base
 *   `https://dev.azure.com/{hostName}/` (the engine builds its ADO URLs from the org name). The second
 *   form matters for legacy `{org}.visualstudio.com` orgs, where orgUrl is the visualstudio.com address.
 * - On a Server page (`isHosted` false) the dev.azure.com base is never used; only `orgUrl` (the collection URL) counts.
 * Without orgUrl and hostName (the ADO address not determined) wiki and repo are never linked.
 */
export function sourceHref(
  source: SourceRef,
  orgUrl: string | undefined,
  hostName: string | undefined,
  isHosted: boolean,
): string | undefined {
  if (source.kind === "msdocs") return source.url.startsWith(LEARN_PREFIX) ? source.url : undefined;
  const prefixes = [orgUrl && `${orgUrl}/`, isHosted && hostName && `https://dev.azure.com/${encodeURIComponent(hostName)}/`];
  return prefixes.some((p) => p && source.url.startsWith(p)) ? source.url : undefined;
}
