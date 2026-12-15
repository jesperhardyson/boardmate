import * as SDK from "azure-devops-extension-sdk";

// Kept tiny on purpose: every entry already bundles the SDK, and this module must not pull in
// i18n (unlike host.ts), so it adds next to nothing to the initial scripts.

/** The organization name on ADO Services (the name dev.azure.com URLs are built from), otherwise undefined.
 * Never a Server collection name: dev.azure.com/{collection} would be someone else's org. */
export function hostedOrgName(): string | undefined {
  try {
    const host = SDK.getHost();
    return host?.isHosted && host.name ? host.name : undefined;
  } catch {
    return undefined;
  }
}

/** True on Azure DevOps Services, false on Server. False where the host can't be read (fail closed: no dev.azure.com links). */
export function isHostedPage(): boolean {
  try {
    return SDK.getHost()?.isHosted === true;
  } catch {
    return false;
  }
}
