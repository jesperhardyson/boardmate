// The organization page's setup checklist: ① AI connection ② Which projects. The step states come from what the
// page already reads; nothing of the checklist is stored.

export interface SetupInput {
  /** unknown = loading or a read error: then no checklist rather than a wrong one. */
  ai: "connected" | "missing" | "unknown";
  /** The saved scope is chosen (or in use). */
  scope: boolean;
}

export interface SetupState {
  done: [boolean, boolean];
  count: number;
  show: boolean;
}

export function setupSteps(s: SetupInput): SetupState {
  const done: [boolean, boolean] = [s.ai === "connected", s.scope];
  const count = done.filter(Boolean).length;
  return { done, count, show: s.ai !== "unknown" && count < 2 };
}
