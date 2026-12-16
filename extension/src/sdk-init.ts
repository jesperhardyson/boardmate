import * as SDK from "azure-devops-extension-sdk";

let ready: Promise<void> | undefined;

export interface InitSdkOptions {
  /**
   * The entry tells the host itself whether it loaded (SDK.notifyLoadSucceeded / notifyLoadFailed), as the dialogs do.
   * The handshake then says loaded: false; otherwise the host counts the page as loaded at the handshake and a later
   * notifyLoadFailed has no effect.
   */
  reportsLoad?: boolean;
}

/** Initializes the Azure DevOps Extension SDK once per iframe and waits for the host handshake. */
export function initSdk(options: InitSdkOptions = {}): Promise<void> {
  if (!ready) {
    if (options.reportsLoad) SDK.init({ loaded: false });
    else SDK.init();
    ready = SDK.ready();
  }
  return ready;
}
