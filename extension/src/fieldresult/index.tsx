import "../ui/styles.css";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import * as SDK from "azure-devops-extension-sdk";
import { initSdk } from "../sdk-init";
import { applyOrgLanguage } from "../i18n/language";
import { DialogFrame } from "../ui/DialogFrame";
import { LoadError, errorText } from "../ui/load-error";
import { ResultDialog } from "./ResultDialog";
import { parseResultConfig, type ResultDialogConfig } from "../workitem/result-dialog-config";
import { t } from "../i18n/en-panel-run";

// The result dialog (contribution `field-result-dialog`): a long suggestion from the work item panel, wide enough to
// compare with the field's current value. The panel's iframe keeps the run and writes the field (`use`/`undo`).
function Loader() {
  const [cfg, setCfg] = useState<ResultDialogConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        await initSdk({ reportsLoad: true });
        // The organization's language before anything with text renders (no English flash).
        await applyOrgLanguage(() => import("../i18n/sv/fieldresult"));
        // From the panel's iframe via the host: validated before anything is shown.
        const parsed = parseResultConfig(SDK.getConfiguration());
        if (!parsed) throw new Error(t("result.badConfig"));
        setCfg(parsed);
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
  if (!cfg) return null;
  return (
    <DialogFrame panel>
      <ResultDialog {...cfg} close={(result) => cfg.close?.(result)} />
    </DialogFrame>
  );
}

render(<Loader />, document.getElementById("root")!);
