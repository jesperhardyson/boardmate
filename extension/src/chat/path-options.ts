import type { ProjectPathsResponse } from "@boardmate/shared";
import { t } from "../i18n/en-picker";

/** An option in the cards' pickers. `label` missing = the value is shown. */
export interface PickerOption {
  value: string;
  label?: string;
  group?: string;
}

/**
 * The picker's options for iteration or area: current and next sprint
 * first (iteration only), then the project's tree, the conversation's known paths
 * that aren't in the tree, and last "Project default" (empty value). Each
 * value occurs once.
 */
export function buildPathOptions(
  kind: "iteration" | "area",
  data: ProjectPathsResponse | null,
  known: readonly string[],
): PickerOption[] {
  const out: PickerOption[] = [];
  const seen = new Set<string>();
  const add = (value: string | undefined, group: string) => {
    if (!value || seen.has(value)) return;
    seen.add(value);
    out.push({ value, group });
  };
  if (kind === "iteration") {
    add(data?.current, t("picker.groupCurrent"));
    add(data?.next, t("picker.groupNext"));
  }
  for (const p of data?.paths ?? []) add(p, t("picker.groupAll"));
  for (const p of known) add(p, t("picker.groupAll"));
  out.push({ value: "", label: t("chat.pathDefault") });
  return out;
}
