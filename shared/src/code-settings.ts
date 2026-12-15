// The project's settings for code and pull requests (the document code:<projectId>).
// Separate module without side effects, so the settings page does not pull in the cards' validation.

export interface CodeSettings {
  enabled: boolean;
  /** "all" or selected repo ids; an empty list means no repos (turned off). */
  repos: "all" | string[];
  pullRequests: boolean;
  /** Files and code search. */
  files: boolean;
  /** The changes in a PR; requires pullRequests. */
  diff: boolean;
}

export const DEFAULT_CODE_SETTINGS: CodeSettings = { enabled: false, repos: "all", pullRequests: true, files: true, diff: false };

const MAX_REPOS = 100;
const MAX_REPO_ID = 64;

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Settings from storage: wrong shape → null; unknown keys are dropped. */
export function checkCodeSettings(x: unknown): CodeSettings | null {
  if (!isRecord(x)) return null;
  const { enabled, repos, pullRequests, files, diff } = x;
  if (typeof enabled !== "boolean" || typeof pullRequests !== "boolean" || typeof files !== "boolean" || typeof diff !== "boolean") return null;
  if (repos !== "all") {
    if (!Array.isArray(repos) || repos.length > MAX_REPOS) return null;
    if (!repos.every((r) => typeof r === "string" && r !== "" && r.length <= MAX_REPO_ID)) return null;
  }
  return { enabled, repos: repos === "all" ? "all" : [...(repos as string[])], pullRequests, files, diff };
}

/** Which tool groups are on: none when code is off or no repos are selected. */
export function codeToolGroups(s: CodeSettings): { pullRequests: boolean; files: boolean; diff: boolean } {
  const on = s.enabled && (s.repos === "all" || s.repos.length > 0);
  return { pullRequests: on && s.pullRequests, files: on && s.files, diff: on && s.pullRequests && s.diff };
}
