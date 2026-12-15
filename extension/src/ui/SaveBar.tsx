import type { SaveState } from "./use-save-action";

export interface SaveBarProps {
  state: SaveState;
  onSave: () => void;
}

export function SaveBar({ state, onSave }: SaveBarProps) {
  return (
    <div className="dt-savebar">
      <button className="dt-btn-primary" onClick={onSave} disabled={state.status === "saving"}>
        Save
      </button>
      <span className="dt-savestatus" role="status" aria-live="polite">
        {state.status === "saving" && "Saving…"}
        {state.status === "saved" && "Saved ✓"}
        {state.status === "error" && `Couldn't save: ${state.error ?? "unknown error"}`}

      </span>
    </div>
  );
}
