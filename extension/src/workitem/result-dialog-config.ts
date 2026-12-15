/** What the result dialog shows: a long single-field suggestion next to the field's current value. */
export interface ResultDialogData {
  /** The template's title. */
  title: string;
  /** The target field's readable name. */
  fieldName: string;
  /** The field's current value in the form; null = the read failed. */
  current: string | null;
  /** The value that is written on Use in field (already converted for the field). */
  proposal: string;
  /** The field shows HTML; false = a string field (plain text). */
  formatted: boolean;
  /** Use in field (in the panel's iframe): null when written, otherwise the error to show. */
  use: () => Promise<string | null>;
  /** Writes the values from before Use in field back: null when done, otherwise the error to show. */
  undo: () => Promise<string | null>;
}

/** How the dialog was closed: Run again, Done (after Use in field) or Cancel; the host's × gives no result. */
export type ResultDialogClose = "rerun" | "done" | "cancel";

/** Opens the result dialog from the panel; `onClose` gets the dialog's result. */
export type OpenResultDialog = (data: ResultDialogData, onClose: (result: unknown) => void) => void;

/** The configuration the dialog's iframe gets from the host: the data, the work item and the host's dialog. */
export interface ResultDialogConfig extends ResultDialogData {
  workItemId?: number;
  workItemTitle?: string;
  close?: (result: ResultDialogClose) => void;
}

const isFn = (x: unknown): x is (...a: unknown[]) => unknown => typeof x === "function";

/**
 * Validates the configuration from the host before anything is shown (the shape only — the values come from the
 * panel's iframe). Wrong shape → null, and the dialog shows an error.
 */
export function parseResultConfig(raw: unknown): ResultDialogConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const { title, fieldName, current, proposal, formatted, use, undo } = o;
  if (typeof title !== "string" || typeof fieldName !== "string" || typeof proposal !== "string") return null;
  if ((current !== null && typeof current !== "string") || typeof formatted !== "boolean" || !isFn(use) || !isFn(undo)) return null;
  // A side panel passes panel.close, a dialog dialog.close.
  const dialog = (o.panel ?? o.dialog) as { close?: unknown } | undefined;
  const close = dialog && isFn(dialog.close) ? (dialog.close as (result?: unknown) => void).bind(dialog) : undefined;
  return {
    title,
    fieldName,
    current,
    proposal,
    formatted,
    use: use as () => Promise<string | null>,
    undo: undo as () => Promise<string | null>,
    ...(typeof o.workItemId === "number" ? { workItemId: o.workItemId } : {}),
    ...(typeof o.workItemTitle === "string" ? { workItemTitle: o.workItemTitle } : {}),
    ...(close ? { close } : {}),
  };
}
