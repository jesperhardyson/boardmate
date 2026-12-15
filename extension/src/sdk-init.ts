import * as SDK from "azure-devops-extension-sdk";

let ready: Promise<void> | undefined;

/** Initializes the Azure DevOps Extension SDK once and waits for the host handshake. */
export function initSdk(): Promise<void> {
  if (!ready) {
    SDK.init();
    ready = SDK.ready();
  }
  return ready;
}
