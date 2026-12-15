import * as SDK from "azure-devops-extension-sdk";

/** The organization this page runs in, from the SDK. */
export function currentOrg(): { id: string; name: string } {
  const { id, name } = SDK.getHost();
  return { id, name };
}

/** The signed-in user, from the SDK. */
export function currentUser(): { id: string; displayName?: string; uniqueName?: string } {
  const { id, displayName, name } = SDK.getUser();
  return { id, ...(displayName ? { displayName } : {}), ...(name ? { uniqueName: name } : {}) };
}
