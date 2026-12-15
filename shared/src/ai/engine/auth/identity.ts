import type { AdoUrls } from "./ado-urls";

/** The verified ADO organization: `id` is connectionData's instanceId (a lowercase GUID). */
export interface OrgIdentity {
  id: string;
  /** The org name as the client sent it (X-Boardmate-Org, verified by connectionData). Display and URLs only, never a key. */
  name: string;
  /** The pseudonymous org reference for logs (org/org-ref.ts), set after validation; never used to authorize. */
  ref?: string;
}

export interface AdoIdentity {
  userId: string;
  userHash: string;
  /** The user's display name and user name (email on Services, DOMAIN\user on
   * Server) from connectionData — for "assign to me". Absent if the response lacks them. */
  person?: { displayName: string; uniqueName: string };
  /** The organization the token was verified against. Everything stored or cached is keyed by `org.id`. */
  org: OrgIdentity;
  /** This request's ADO hosts, built from the verified org name (adoUrlsFor). */
  ado: AdoUrls;
}
