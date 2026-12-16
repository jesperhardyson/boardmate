import * as SDK from "azure-devops-extension-sdk";
import { pageIsHosted } from "./page-hosted";

export { pageIsHosted } from "./page-hosted";

// Kept tiny on purpose: every entry already bundles the SDK, and this module must not pull in
// i18n (unlike host.ts), so it adds next to nothing to the initial scripts.

/** The organization name on ADO Services (the name dev.azure.com URLs are built from), otherwise undefined.
 * Never a Server collection name: dev.azure.com/{collection} would be someone else's org. */
export function hostedOrgName(): string | undefined {
  try {
    const host = SDK.getHost();
    return pageIsHosted() && host?.name ? host.name : undefined;
  } catch {
    return undefined;
  }
}

/** True on Azure DevOps Services, false on Server. False where the host can't be read (fail closed: no dev.azure.com links). */
export function isHostedPage(): boolean {
  return pageIsHosted();
}

/** Services (organization) or Server (collection), and the host's name ("" when it can't be read). Server where the
 * host can't be read, like isHostedPage. */
export function pageEnvironment(): { kind: "services" | "server"; name: string } {
  try {
    const host = SDK.getHost();
    return { kind: pageIsHosted() ? "services" : "server", name: typeof host?.name === "string" ? host.name : "" };
  } catch {
    return { kind: "server", name: "" };
  }
}
