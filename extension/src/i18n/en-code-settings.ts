// The Code and pull requests settings section (phase 4). Separate file so the strings ship
// with the section's lazy chunk and not the settings page's initial script.
import { localize } from "./localize";
import type { SourceStatus } from "@boardmate/shared";

export const enCodeSettings = /* @__PURE__ */ localize("code-settings", "", {
  heading: "Code and pull requests",
  intro:
    "The assistant can search code, show files and tell you about pull requests. It only reads, and only what the user has access to. Off by default.",
  enabled: "Let the assistant read code and pull requests",
  warning:
    "Source code can contain secrets and sensitive logic. Code excerpts are sent to the project's AI model when someone asks about them. The assistant hides values that look like passwords and keys, but can't find them all.",
  reposHeading: "Which repos?",
  allRepos: "All repos in the project",
  chosenRepos: "Only selected repos",
  noRepos: "Select at least one repo.",
  gone: "(no longer exists)",
  reposFailed: "Couldn't read the repos right now. Selections already saved are kept.",
  partsHeading: "What the assistant can do",
  pullRequests: "Pull requests: lists, status, reviewers and changed files",
  files: "Read files and search code",
  diff: "Read the changes in a PR (diff)",
  repoDocs: "The repo selection applies to code and pull requests. Docs in repos (.md) follow the setting above.",
  loading: "Loading settings …",
} as const);

export const CODE_STATUS: Record<SourceStatus, string> = /* @__PURE__ */ localize("code-settings", "CODE_STATUS", {
  "pending-approval": "An administrator needs to approve the permission to read code.",
  "basic-search": "Code Search isn't installed: code search doesn't work, but files and pull requests do.",
  active: "Code and code search are available.",
  unavailable: "Couldn't read the status right now.",
});
