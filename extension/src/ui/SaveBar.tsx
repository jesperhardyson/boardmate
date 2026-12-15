import type { SaveState } from "./use-save-action";
import { fill, t } from "../i18n/en-ui";

export interface SaveBarProps {
  state: SaveState;
  onSave: () => void;
}

export function SaveBar({ state, onSave }: SaveBarProps) {
  return (
    <div className="dt-savebar">
      <button className="dt-btn-primary" onClick={onSave} disabled={state.status === "saving"}>
        {t("ui.save")}
      </button>
      <span className="dt-savestatus" role="status" aria-live="polite">
        {state.status === "saving" && t("ui.saving")}
        {state.status === "saved" && t("ui.saved")}
        {state.status === "error" && fill(t("ui.saveFailed"), { error: state.error ?? t("ui.unknownError") })}
      </span>
    </div>
  );
}
