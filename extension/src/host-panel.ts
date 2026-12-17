import * as SDK from "azure-devops-extension-sdk";
import type { IHostPageLayoutService } from "azure-devops-extension-api/Common/CommonServices";
import { testStepsTitle } from "./i18n/en-host";

// The Boardmate sidebar's and the test steps dialog's openers, on their own so the menu's tiny script (entry menu)
// doesn't carry host.ts.

/** The host page's layout service (a stable id; the package's enums don't bundle cleanly). */
const HOST_PAGE_LAYOUT_SERVICE_ID = "ms.vss-features.host-page-layout-service";

/** `PanelSize.Large` in azure-devops-extension-api (a `const enum`, which doesn't bundle cleanly). */
export const PANEL_SIZE_LARGE = 2;

/**
 * The Boardmate sidebar (contribution `insights-dialog`, entry insights) as a large side panel in the host page:
 * the host draws a title band with the close button anyway, so it carries the product name; our header names the work item.
 * Not light dismiss: the panel holds a conversation and may have a write in progress. `onClose` gets the panel's
 * result; nothing when the host's close button closes it.
 */
export async function openSidebar(configuration: unknown, onClose?: (result: unknown) => void): Promise<void> {
  const layout = await SDK.getService<IHostPageLayoutService>(HOST_PAGE_LAYOUT_SERVICE_ID);
  layout.openPanel<unknown>(`${SDK.getExtensionContext().id}.insights-dialog`, {
    title: "Boardmate",
    configuration,
    size: PANEL_SIZE_LARGE,
    lightDismiss: false,
    ...(onClose ? { onClose } : {}),
  });
}

/**
 * The test steps view (contribution `test-steps-dialog`, entry teststeps), from the field panel's Steps row, the
 * "Boardmate: Test steps" menu item and the chat: a large side panel (ADO's dialogs are a fixed ~480 px, too narrow for
 * the table). Not light dismiss: a write may be in progress. `onClose` gets "written" after a write; nothing otherwise.
 */
export async function openTestStepsDialog(configuration: unknown, onClose?: (result: unknown) => void): Promise<void> {
  const layout = await SDK.getService<IHostPageLayoutService>(HOST_PAGE_LAYOUT_SERVICE_ID);
  layout.openPanel<unknown>(`${SDK.getExtensionContext().id}.test-steps-dialog`, {
    title: testStepsTitle(),
    configuration,
    size: PANEL_SIZE_LARGE,
    lightDismiss: false,
    ...(onClose ? { onClose } : {}),
  });
}
