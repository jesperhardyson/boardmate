import type { ChildGeneratorProps } from "./ChildGenerator";
import { PROJECT_NOT_ENABLED } from "../api/project-off";

/**
 * The child generator's calls while Boardmate is off for the project: the generator shows its notice and asks for no
 * AI connection, so nothing is generated, and a create that still gets here writes nothing. When the project is on,
 * the calls come from the browser (breakdown-local/host.tsx).
 */
export const offChildgenCalls: Pick<ChildGeneratorProps, "generate" | "create"> = {
  // Nothing to generate.
  generate: async function* () {
    return;
  },
  create: () => Promise.reject(new Error(PROJECT_NOT_ENABLED)),
};
