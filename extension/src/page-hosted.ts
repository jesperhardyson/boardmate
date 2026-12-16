import * as SDK from "azure-devops-extension-sdk";
import { isServicesHost } from "@boardmate/shared/src/ai/engine/auth/ado-urls";

// Its own module, and as small as it can be: host.ts needs it in every entry's initial script (ado-urls.ts is there anyway).

/**
 * Services (true) or Server (false). The host's isHosted says so on most pages, but the work item form's older
 * handshake leaves it out (it sends only id, name and type). Then the page context's host decides: Services only on a
 * Microsoft host. Anything else, or nothing readable, is Server (fails closed: the token never goes to dev.azure.com
 * from a Server page).
 */
export function pageIsHosted(): boolean {
  try {
    const hosted = (SDK.getHost() as { isHosted?: unknown }).isHosted;
    if (typeof hosted === "boolean") return hosted;
    // No page context or host there throws; a missing authority gives "undefined", which is no Services host.
    const page = SDK.getPageContext() as unknown as { webContext: { host: { authority: unknown } } };
    return isServicesHost(String(page.webContext.host.authority));
  } catch {
    return false;
  }
}
