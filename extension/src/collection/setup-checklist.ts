// The organization page's setup checklist: ① AI connection ② Which projects ③ Environment check. The step states come
// from what the page already reads; nothing of the checklist is stored.

export interface SetupInput {
  /** unknown = loading or a read error: then no checklist rather than a wrong one. */
  ai: "connected" | "missing" | "unknown";
  /** The saved scope is chosen (or in use). */
  scope: boolean;
  /** Every environment row is ok; unknown = the probes haven't answered yet (not done). */
  environment: boolean | "unknown";
}

export interface SetupState {
  done: [boolean, boolean, boolean];
  count: number;
  show: boolean;
}

export function setupSteps(s: SetupInput): SetupState {
  const done: [boolean, boolean, boolean] = [s.ai === "connected", s.scope, s.environment === true];
  const count = done.filter(Boolean).length;
  // Search or Analytics may be left out on purpose: once steps 1 and 2 are done the checklist hides, and the
  // Environment card keeps showing what is missing.
  return { done, count, show: s.ai !== "unknown" && !(done[0] && done[1]) };
}
