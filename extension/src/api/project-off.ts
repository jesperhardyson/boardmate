// Boardmate turned off for the project: the local calls fail with this text (or an error chunk with the code), and the
// surfaces then show the same notice as when the settings say off up front (ui/ProjectOffNotice).

/** The error for a project where Boardmate isn't on. */
export const PROJECT_NOT_ENABLED = "the feature is not enabled for this project";
/** The error chunk's code for that answer. */
export const PROJECT_OFF_CODE = "project-off";

/** A thrown error with that text, or an error chunk with the code. */
export const isProjectOffError = (e: unknown): boolean =>
  (e instanceof Error && e.message === PROJECT_NOT_ENABLED) || (e as { code?: unknown } | null)?.code === PROJECT_OFF_CODE;
