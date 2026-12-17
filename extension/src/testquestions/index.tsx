import "../ui/styles.css";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import * as SDK from "azure-devops-extension-sdk";
import { CHAT_TOOL_NAMES } from "@boardmate/shared/src/chat-tool-names";
import { initSdk } from "../sdk-init";
import { applyOrgLanguage } from "../i18n/language";
import { storeQuestions } from "../chat/test-questions";
import { clearQuestions, loadQuestions } from "./store";
import { QuestionsView } from "./QuestionsView";
import { LoadError, errorText } from "../ui/load-error";
import { DialogFrame } from "../ui/DialogFrame";

/** The hub's configuration for the dialog (openQuestionsDialog). */
interface DialogConfig {
  projectId: string;
  dialog?: { close: (result?: unknown) => void };
}

/** Downloads the file in the browser; nothing is sent anywhere. */
function downloadJson(json: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function Loader() {
  const [cfg, setCfg] = useState<DialogConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        await initSdk({ reportsLoad: true });
        // The organization's language before anything with text renders (no English flash).
        await applyOrgLanguage(() => import("../i18n/sv/testquestions"));
        setCfg(SDK.getConfiguration() as DialogConfig);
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
  const projectId = typeof cfg.projectId === "string" ? cfg.projectId : "";
  return (
    <DialogFrame>
      <QuestionsView
        questions={loadQuestions(projectId)}
        toolNames={CHAT_TOOL_NAMES}
        onChange={(list) => storeQuestions(projectId, list)}
        onClear={() => clearQuestions(projectId)}
        onDownload={downloadJson}
        onClose={() => cfg.dialog?.close()}
        now={Date.now()}
      />
    </DialogFrame>
  );
}

render(<Loader />, document.getElementById("root")!);
