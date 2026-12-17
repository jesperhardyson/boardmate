import "../ui/styles.css";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import * as SDK from "azure-devops-extension-sdk";
import { initSdk } from "../sdk-init";
import { applyOrgLanguage } from "../i18n/language";
import { adoOrgBaseUrlAtMount, getToken } from "../host";
import { DialogFrame } from "../ui/DialogFrame";
import { openSidebar } from "../host-panel";
import { LoadError, errorText } from "../ui/load-error";
import { remoteFieldReader, writeFieldTested } from "../api/remote-field-writer";
import { STEPS_FIELD } from "@boardmate/shared/src/test-steps";
import { TestStepsDialog, type TestStepsDeps } from "./TestStepsDialog";
import { parseTestStepsConfig, type TestStepsClose, type TestStepsConfig } from "./config";
import { t } from "../i18n/en-teststeps";
import { lazyPanel } from "../settings/lazy-panel";
import type { LocalGateProps } from "./LocalGate";

/** Waits for this user's AI connection, then gives the suggestion from the browser (a lazy chunk). */
const LocalGate = lazyPanel<LocalGateProps>(() => import("./LocalGate").then((m) => m.LocalGate));

// The test steps dialog (contribution `test-steps-dialog`): opened from the field panel's Steps row and from the
// "Boardmate: Test steps" menu item. Reads, suggests and writes from the browser with the user's own token and AI.
function Loader() {
  const [ready, setReady] = useState<{ cfg: TestStepsConfig; deps: Omit<TestStepsDeps, "suggest">; adoBaseUrl: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        // The dialog reports its own load below (succeeded or failed), so the handshake doesn't.
        await initSdk({ reportsLoad: true });
        // The organization's language before anything with text renders (no English flash).
        await applyOrgLanguage(() => import("../i18n/sv/teststeps"));
        // From the panel's or the menu's iframe via the host: validated before anything is read.
        const cfg = parseTestStepsConfig(SDK.getConfiguration());
        if (!cfg) throw new Error(t("ts.badConfig"));
        const adoBaseUrl = await adoOrgBaseUrlAtMount();
        if (!adoBaseUrl) throw new Error(t("ts.badConfig"));
        const ado = { adoBaseUrl, projectId: cfg.projectId, getToken };
        const reader = remoteFieldReader(ado);
        setReady({
          cfg,
          adoBaseUrl,
          deps: {
            read: () => reader.readField(cfg.workItemId, STEPS_FIELD),
            write: (xml, rev) => writeFieldTested(ado, cfg.workItemId, STEPS_FIELD, xml, rev),
          },
        });
        SDK.notifyLoadSucceeded();
      } catch (e) {
        const message = errorText(e);
        setError(message);
        try {
          SDK.notifyLoadFailed(message);
        } catch {
          // without a handshake there's no host to tell
        }
      }
    })();
  }, []);
  if (error) return <LoadError message={error} />;
  if (!ready) return null;
  const { cfg, deps, adoBaseUrl } = ready;
  const close = (result?: TestStepsClose) => cfg.close?.(result);
  // Not a test case: Break down on the same work item makes test cases with steps. The sidebar opens first, then this
  // panel closes (closing first would end this frame before the host gets the request).
  const breakDown = () =>
    void openSidebar({ projectId: cfg.projectId, workItemIds: [cfg.workItemId], tab: "breakdown", total: 1 }).then(
      () => close(),
      (e: unknown) => console.error("Boardmate: couldn't open Break down", e),
    );
  const dialog = (d: TestStepsDeps) => (
    <TestStepsDialog workItemId={cfg.workItemId} fromForm={cfg.fromForm} unsaved={cfg.unsaved} deps={d} close={close} onBreakDown={breakDown} />
  );
  return (
    <DialogFrame panel>
      <LocalGate projectId={cfg.projectId} workItemId={cfg.workItemId} adoBaseUrl={adoBaseUrl} getToken={getToken} onCancel={() => close()}>
        {(suggest) => dialog({ ...deps, suggest })}
      </LocalGate>
    </DialogFrame>
  );
}

render(<Loader />, document.getElementById("root")!);
