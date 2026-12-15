import { markdownToHtml } from "./markdown-html";
import { textToHtml } from "./html";

// The chat's reach into the rest of Azure DevOps: comments with @mentions, artifact links (pull request, commit,
// branch, build) and test plans. The engine validates against ADO and sends one of these payloads; the hub's lazy
// cards check it again with the functions below and write with the user's token only after approval.
// Imported by path (never via the shared index), so the hub's initial script does not carry it.

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x > 0;
const isText = (x: unknown, max: number): x is string => typeof x === "string" && x.trim() !== "" && x.length <= max;
const rec = (x: unknown): Record<string, unknown> | null =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null;

export const isGuid = (x: unknown): x is string => typeof x === "string" && GUID.test(x);

/** Comments: the model's markdown is capped at this many characters. */
export const MAX_COMMENT_LENGTH = 4000;
/** At most this many people are mentioned in one comment. */
export const MAX_COMMENT_MENTIONS = 5;
/** Display names in the payloads. */
const MAX_NAME = 200;
/** A mention in the comment text: `@[n]`, n = the index in `mentions`. */
export const MENTION_TOKEN = /@\[(\d)\]/g;

export interface CommentMention {
  /** The identity's id (GUID): what ADO's mention markup needs to notify the person. */
  id: string;
  displayName: string;
}

/** The `comment-proposal` chunk: a new comment on a work item in the project. */
export interface CommentProposal {
  workItemId: number;
  /** Simple markdown; `@[n]` marks where mention n goes. */
  text: string;
  mentions: CommentMention[];
}

/** A valid comment suggestion, otherwise null. Every `@[n]` must point to a mention. */
export function checkCommentProposal(x: unknown): CommentProposal | null {
  const o = rec(x);
  if (!o || !isId(o.workItemId) || !isText(o.text, MAX_COMMENT_LENGTH) || !Array.isArray(o.mentions)) return null;
  if (o.mentions.length > MAX_COMMENT_MENTIONS) return null;
  const mentions: CommentMention[] = [];
  for (const m of o.mentions) {
    const r = rec(m);
    if (!r || !isGuid(r.id) || !isText(r.displayName, MAX_NAME)) return null;
    mentions.push({ id: r.id, displayName: r.displayName.replace(/\s+/g, " ").trim() });
  }
  for (const [, n] of o.text.matchAll(MENTION_TOKEN)) if (Number(n) >= mentions.length) return null;
  return { workItemId: o.workItemId, text: o.text, mentions };
}

/**
 * The comment's HTML for ADO: the markdown subset (escaped, our own tags) and each `@[n]` as ADO's mention markup,
 * `<a href="#" data-vss-mention="version:2.0,{id}">@Name</a>`, which notifies the person. The id is a checked GUID
 * and the name is escaped.
 */
export function commentHtml(p: CommentProposal): string {
  return markdownToHtml(p.text).replace(MENTION_TOKEN, (token, n: string) => {
    const m = p.mentions[Number(n)];
    return m ? `<a href="#" data-vss-mention="version:2.0,${m.id.toLowerCase()}">@${textToHtml(m.displayName)}</a>` : token;
  });
}

// ---- Artifact links -------------------------------------------------------------------------------------------

export type ArtifactKind = "pull-request" | "commit" | "branch" | "build";
export const ARTIFACT_KINDS: readonly ArtifactKind[] = ["pull-request", "commit", "branch", "build"];

/** The relation's `attributes.name`, exactly as ADO's own links. */
export const ARTIFACT_LINK_NAMES: Readonly<Record<ArtifactKind, string>> = {
  "pull-request": "Pull Request",
  commit: "Fixed in Commit",
  branch: "Branch",
  build: "Build",
};

const MAX_LABEL = 300;
const MAX_ARTIFACT_URL = 1000;

/**
 * The artifact's vstfs URI, built like ADO: `vstfs:///Git/PullRequestId/{project}%2F{repo}%2F{pr}`,
 * `vstfs:///Git/Commit/{project}%2F{repo}%2F{sha}`, `vstfs:///Git/Ref/{project}%2F{repo}%2FGB{branch, encoded}` and
 * `vstfs:///Build/Build/{id}`. `ref` is the PR id, the full commit sha, the branch name (without refs/heads/) or the build id.
 */
export function artifactUri(kind: ArtifactKind, projectId: string, repoId: string, ref: string | number): string {
  const git = (type: string, tail: string) => `vstfs:///Git/${type}/${projectId.toLowerCase()}%2F${repoId.toLowerCase()}%2F${tail}`;
  if (kind === "pull-request") return git("PullRequestId", String(ref));
  if (kind === "commit") return git("Commit", String(ref).toLowerCase());
  if (kind === "branch") return git("Ref", `GB${encodeURIComponent(String(ref))}`);
  return `vstfs:///Build/Build/${ref}`;
}

const G = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const URI_SHAPES: Readonly<Record<ArtifactKind, RegExp>> = {
  "pull-request": new RegExp(`^vstfs:///Git/PullRequestId/(${G})%2F${G}%2F[1-9]\\d{0,9}$`, "i"),
  commit: new RegExp(`^vstfs:///Git/Commit/(${G})%2F${G}%2F[0-9a-f]{40}$`, "i"),
  branch: new RegExp(`^vstfs:///Git/Ref/(${G})%2F${G}%2FGB[A-Za-z0-9%._~!*'()-]+$`),
  build: /^vstfs:\/\/\/Build\/Build\/[1-9]\d{0,9}$/,
};

/** The project id in a Git artifact URI (null for builds and unknown shapes). */
export function artifactProject(kind: ArtifactKind, url: string): string | null {
  return URI_SHAPES[kind].exec(url)?.[1]?.toLowerCase() ?? null;
}

/** The `artifact-link-proposal` chunk: add or remove an artifact link on a work item. */
export interface ArtifactLinkProposal {
  workItemId: number;
  kind: ArtifactKind;
  /** The vstfs URI (built by the engine from ids it verified in the project). */
  url: string;
  /** What the card shows, e.g. "Pull request 12: Fix login (web)". Shown as text. */
  label: string;
  action: "add" | "remove";
}

/** A valid artifact link suggestion, otherwise null. The URI must have exactly the kind's shape. */
export function checkArtifactLinkProposal(x: unknown): ArtifactLinkProposal | null {
  const o = rec(x);
  if (!o || !isId(o.workItemId) || typeof o.kind !== "string" || !Object.hasOwn(URI_SHAPES, o.kind)) return null;
  const kind = o.kind as ArtifactKind;
  if (typeof o.url !== "string" || o.url.length > MAX_ARTIFACT_URL || !URI_SHAPES[kind].test(o.url)) return null;
  if (!isText(o.label, MAX_LABEL) || (o.action !== "add" && o.action !== "remove")) return null;
  return { workItemId: o.workItemId, kind, url: o.url, label: o.label.replace(/\s+/g, " ").trim(), action: o.action };
}

// ---- Test plans -----------------------------------------------------------------------------------------------

/** At most this many test cases are added to a suite in one suggestion. */
export const MAX_SUITE_CASES = 50;
/** ADO's limit for a suite's name. */
export const MAX_SUITE_NAME = 256;

export interface TestCaseRow {
  id: number;
  title: string;
}

/** The `test-cases-proposal` chunk: add existing test cases to a suite. */
export interface TestCasesProposal {
  planId: number;
  planName: string;
  suiteId: number;
  suiteName: string;
  items: TestCaseRow[];
}

/** The `test-suite-proposal` chunk: a new static suite under a parent suite. */
export interface TestSuiteProposal {
  planId: number;
  planName: string;
  parentSuiteId: number;
  parentName: string;
  name: string;
}

/** A valid suggestion to add test cases, otherwise null (1–50 unique rows). */
export function checkTestCasesProposal(x: unknown): TestCasesProposal | null {
  const o = rec(x);
  if (!o || !isId(o.planId) || !isId(o.suiteId) || !isText(o.planName, MAX_NAME) || !isText(o.suiteName, MAX_SUITE_NAME)) return null;
  if (!Array.isArray(o.items) || o.items.length === 0 || o.items.length > MAX_SUITE_CASES) return null;
  const seen = new Set<number>();
  const items: TestCaseRow[] = [];
  for (const it of o.items) {
    const r = rec(it);
    if (!r || !isId(r.id) || seen.has(r.id) || typeof r.title !== "string" || r.title.length > 255) return null;
    seen.add(r.id);
    items.push({ id: r.id, title: r.title });
  }
  return { planId: o.planId, planName: o.planName, suiteId: o.suiteId, suiteName: o.suiteName, items };
}

/** A valid suggestion for a new suite, otherwise null. The name is one line without `\` or `/`. */
export function checkTestSuiteProposal(x: unknown): TestSuiteProposal | null {
  const o = rec(x);
  if (!o || !isId(o.planId) || !isId(o.parentSuiteId) || !isText(o.planName, MAX_NAME) || !isText(o.parentName, MAX_SUITE_NAME)) return null;
  const name = suiteNameError(o.name) === null ? (o.name as string).trim() : null;
  return name === null ? null : { planId: o.planId, planName: o.planName, parentSuiteId: o.parentSuiteId, parentName: o.parentName, name };
}

/** Why a suite name is invalid, or null when it is valid. */
export function suiteNameError(name: unknown): string | null {
  if (typeof name !== "string" || name.trim() === "") return "give the suite a name";
  if (name.trim().length > MAX_SUITE_NAME) return `the name is longer than ${MAX_SUITE_NAME} characters`;
  if (/[\r\n\\/]/.test(name)) return "the name must be one line without \\ or /";
  return null;
}
