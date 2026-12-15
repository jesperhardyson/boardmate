import type { ChildTypePairsAnswer } from "@boardmate/shared/src/ai/engine/breakdown/breakdown";

/** The project's type pairs, read in the browser with the user's token (a lazy chunk). */
export function loadChildTypePairs(projectId: string): Promise<ChildTypePairsAnswer> {
  return import("../breakdown-local/host").then((m) => m.childTypePairs(projectId));
}
