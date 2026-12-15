/** How the dialog closes: "written" when the steps were written (the form refreshes), otherwise nothing. */
export type TestStepsClose = "written" | undefined;

/** The configuration the dialog's iframe gets from the host (the field panel or the menu). */
export interface TestStepsConfig {
  projectId: string;
  workItemId: number;
  /** Opened from the field panel, which refreshes the form after a write. */
  fromForm?: boolean;
  /** Opened from a form with unsaved changes (the toolbar menu): the dialog asks to save first. */
  unsaved?: boolean;
  close?: (result?: TestStepsClose) => void;
}

const isFn = (x: unknown): x is (...a: unknown[]) => unknown => typeof x === "function";

/** Validates the configuration before anything is read or shown; wrong shape → null. */
export function parseTestStepsConfig(raw: unknown): TestStepsConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const { projectId, workItemId } = o;
  if (typeof projectId !== "string" || projectId === "" || projectId.length > 64) return null;
  if (typeof workItemId !== "number" || !Number.isSafeInteger(workItemId) || workItemId <= 0) return null;
  // A side panel passes panel.close, a dialog dialog.close.
  const dialog = (o.panel ?? o.dialog) as { close?: unknown } | undefined;
  const close = dialog && isFn(dialog.close) ? (dialog.close as (result?: unknown) => void).bind(dialog) : undefined;
  return { projectId, workItemId, ...(o.fromForm === true ? { fromForm: true } : {}), ...(o.unsaved === true ? { unsaved: true } : {}), ...(close ? { close } : {}) };
}
