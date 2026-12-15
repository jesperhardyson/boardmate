// The field panel's "Write/Improve test steps" row (T1–T2): only on types with the Steps field. Kept tiny — the dialog
// (entry teststeps) has the parser and everything else, so the panel's startup script doesn't carry it.

const STEPS_REF = "Microsoft.VSTS.TCM.Steps";

/** "write" (no steps yet), "improve" (has steps or shared steps) or null (the type has no Steps field). */
export function stepsRowMode(fieldRefs: string[], value: unknown): "write" | "improve" | null {
  if (!fieldRefs.includes(STEPS_REF)) return null;
  return typeof value === "string" && /<(step|compref)\b/.test(value) ? "improve" : "write";
}

/** The dialog writes the saved work item with a revision test: unsaved changes in the form would conflict. */
export async function openStepsUnlessDirty(form: { isDirty(): Promise<boolean> }, open: () => Promise<void>): Promise<"dirty" | "opened"> {
  if (await form.isDirty()) return "dirty";
  await open();
  return "opened";
}
