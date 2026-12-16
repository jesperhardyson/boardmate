import { t } from "../i18n/en-ui";
import { useCallback, useState } from "preact/hooks";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export interface SaveState {
  status: SaveStatus;
  error?: string;
}

/** Runs an async save and exposes status + error — nothing is silently swallowed. */
export function useSaveAction(fn: () => Promise<void>): { state: SaveState; save: () => void } {
  const [state, setState] = useState<SaveState>({ status: "idle" });
  const save = useCallback(() => {
    setState({ status: "saving" });
    fn().then(
      () => setState({ status: "saved" }),
      (e: unknown) =>
        setState({ status: "error", error: e instanceof Error ? e.message : t("ui.unknownError") }),
    );
  }, [fn]);
  return { state, save };
}
