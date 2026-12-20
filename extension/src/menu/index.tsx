import * as SDK from "azure-devops-extension-sdk";
import { openSidebar, openTestStepsDialog } from "../host-panel";
import { menuRequest, stepsAction, type SidebarTab } from "./menu-logic";
import { initSdk } from "../sdk-init";

// The organization's language, read the first time test steps opens (the panel's title is in it; English if it can't be
// read) — not at load: this page loads with every Boards page.
let language: Promise<void> | undefined;
const languageReady = (): Promise<void> =>
  (language ??= initSdk()
    .then(() => import("../i18n/language"))
    .then(({ applyOrgLanguage }) => applyOrgLanguage(() => import("../i18n/sv/menu")))
    // The language module didn't load: open in English.
    .catch((e: unknown) => console.error("Boardmate: couldn't read the organization's language", e)));

// The Boardmate menu actions' handler: a hidden page that ADO loads for the work item context menus and the form's
// toolbar menu. All four are static ms.vss-web.action items — ADO's Boards menus render neither an action provider's
// submenu (checked live 2026-10-27) nor a flat provider item (2026-10-28) — so this page answers their execute().
// Kept tiny — no UI framework.

/** The manifest's registeredObjectId per action (the same in the dev and prod packages). */
const ACTIONS: Record<string, SidebarTab> = {
  "boardmate-ask": "chat",
  "boardmate-insights": "insights",
  "boardmate-breakdown": "breakdown",
};

for (const [objectId, tab] of Object.entries(ACTIONS)) {
  SDK.register(objectId, () => ({
    execute: (context: unknown) => {
      const req = menuRequest(context, tab);
      if (!req) return;
      // The current project: the sidebar refuses work items from other projects (owner decision 2026-10-27).
      void openSidebar({ projectId: SDK.getWebContext().project?.id ?? "", ...req }).catch((e: unknown) =>
        console.error("Boardmate: couldn't open the sidebar", e),
      );
    },
  }));
}
// "Boardmate: Test steps": the test steps dialog for one work item (it tells a non–test case itself); several → the
// sidebar on Chat.
SDK.register("boardmate-test-steps", () => ({
  execute: (context: unknown) => {
    const req = stepsAction(context);
    if (!req) return;
    const projectId = SDK.getWebContext().project?.id ?? "";
    const opened = languageReady().then(() =>
      "sidebar" in req
        ? openSidebar({ projectId, ...req.sidebar })
        : openTestStepsDialog({ projectId, workItemId: req.workItemId, ...(req.unsaved ? { unsaved: true } : {}) }),
    );
    void opened.catch((e: unknown) => console.error("Boardmate: couldn't open test steps", e));
  },
}));
void initSdk();
