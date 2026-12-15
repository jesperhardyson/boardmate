import { fill, t } from "../i18n/en-settings";

// The shared save bar at the bottom of the settings pages (project and organization): number of unsaved
// changes, status, Undo and Save. Only visible when something has changed or was just saved; stays in the DOM so that
// the status line is announced.

export type SaveStatus = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "failed"; text: string };

export interface StickySaveBarProps {
  changes: number;
  status: SaveStatus;
  onUndo: () => void;
  onSave: () => void;
}

export function StickySaveBar({ changes, status, onUndo, onSave }: StickySaveBarProps) {
  const statusText =
    status.kind === "saving" ? t("save.saving") : status.kind === "saved" && changes === 0 ? t("save.saved") : status.kind === "failed" ? status.text : "";
  const busy = changes === 0 || status.kind === "saving";
  return (
    <div className="ps-savebar" role="region" aria-label={t("save.save")} hidden={changes === 0 && status.kind === "idle"}>
      <span className="ps-save-count">{changes === 0 ? t("save.none") : changes === 1 ? t("save.one") : fill(t("save.many"), { n: changes })}</span>
      <span className={`ps-save-status${status.kind === "failed" ? " is-error" : ""}`} role={status.kind === "failed" ? "alert" : "status"}>
        {statusText}
      </span>
      <button type="button" className="btn-ghost" disabled={busy} onClick={onUndo}>
        {t("save.undo")}
      </button>
      <button type="button" className="dt-btn-primary" disabled={busy} onClick={onSave}>
        {t("save.save")}
      </button>
    </div>
  );
}
