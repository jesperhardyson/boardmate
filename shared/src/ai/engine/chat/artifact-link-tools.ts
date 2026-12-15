import { ADO_API_VERSION } from "@boardmate/shared";
import { ARTIFACT_KINDS, artifactUri, type ArtifactKind, type ArtifactLinkProposal } from "@boardmate/shared/src/reach";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { stripFenceMarkers } from "@boardmate/shared/src/ai/fence";
import { adoFetch } from "../ado-fetch";
import { existingIds, PROPOSAL_SHOWN } from "./move-link-tools";
import { adoFailure, notInProjectResult, parseWorkItemId, type ToolExecContext, type ToolResult } from "./tool-common";

// propose_artifact_link: link a work item to a pull request, commit, branch or build in THIS project (or remove such
// a link). Every artifact is read with the user's token through a project-scoped URL, and its project is compared
// with the current one before anything is proposed. The vstfs URI is built here from verified ids, never taken from
// the model. Writes nothing: the hub's card writes the relation after approval (rev-tested).

export const PROPOSE_ARTIFACT_LINK_TOOL: ToolDefinition = {
  name: "propose_artifact_link",
  description:
    "Drafts linking (or unlinking) a work item and a pull request, commit, branch or build; the user approves. " +
    "ref: the pull request id, commit sha, branch name or build id; repo for a commit or branch.",
  parameters: {
    type: "object",
    properties: {
      id: { type: "integer" },
      kind: { type: "string", enum: [...ARTIFACT_KINDS] },
      ref: { type: "string" },
      repo: { type: "string" },
      action: { type: "string", enum: ["add", "remove"] },
    },
    required: ["id", "kind", "ref"],
  },
};

const API_VERSION = ADO_API_VERSION;
const LABEL_TEXT_MAX = 120;
const fail = (content: string): ToolResult => ({ ok: false, content });
type Failure = ToolResult & { ok: false };
const isFailure = (x: unknown): x is Failure => typeof x === "object" && x !== null && (x as { ok?: unknown }).ok === false;
const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const str = (x: unknown): string => (typeof x === "string" ? x : "");
/** Untrusted ADO text in a label: no fence markers, one line, capped. */
const oneLine = (s: string, max = LABEL_TEXT_MAX): string => {
  const t = stripFenceMarkers(s).replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const sameProject = (x: unknown, ctx: ToolExecContext): boolean => str(rec(x).id).toLowerCase() === ctx.projectId.toLowerCase();
const NOT_HERE = (what: string) => fail(`${what} is not in this project — only artifacts in the current project can be linked`);

async function getJson(url: string, ctx: ToolExecContext, notFound: string): Promise<Record<string, unknown> | Failure> {
  const res = await adoFetch(ctx.fetchFn, url, { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal });
  if (!res.ok) return adoFailure(res.status, notFound) as Failure;
  const body: unknown = await res.json().catch(() => null);
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : fail("unexpected response from Azure DevOps") as Failure;
}

const api = (ctx: ToolExecContext) => `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis`;

/** The repo by name, in this project. */
async function projectRepo(name: string, ctx: ToolExecContext): Promise<{ id: string; name: string } | Failure> {
  const repo = await getJson(`${api(ctx)}/git/repositories/${encodeURIComponent(name)}?api-version=${API_VERSION}`, ctx, `the repo "${name}" was not found in the project`);
  if (isFailure(repo)) return repo;
  if (!sameProject(repo.project, ctx)) return NOT_HERE(`the repo "${name}"`) as Failure;
  const id = str(repo.id);
  return id ? { id, name: str(repo.name) || name } : (fail("unexpected response from Azure DevOps") as Failure);
}

interface Resolved {
  url: string;
  label: string;
}

async function resolveArtifact(kind: ArtifactKind, args: Record<string, unknown>, ctx: ToolExecContext): Promise<Resolved | Failure> {
  if (kind === "build") {
    const id = parseWorkItemId(args.ref);
    if (id === null) return fail("give the build's id as ref") as Failure;
    const b = await getJson(`${api(ctx)}/build/builds/${id}?api-version=${API_VERSION}`, ctx, `build ${id} was not found in the project`);
    if (isFailure(b)) return b;
    if (!sameProject(b.project, ctx)) return NOT_HERE(`build ${id}`) as Failure;
    const number = oneLine(str(b.buildNumber)) || String(id);
    const definition = oneLine(str(rec(b.definition).name));
    return { url: artifactUri("build", ctx.projectId, "", id), label: `Build ${number}${definition ? ` (${definition})` : ""}` };
  }
  if (kind === "pull-request") {
    const id = parseWorkItemId(args.ref);
    if (id === null) return fail("give the pull request's id as ref") as Failure;
    const pr = await getJson(`${api(ctx)}/git/pullrequests/${id}?api-version=${API_VERSION}`, ctx, `pull request ${id} was not found in the project`);
    if (isFailure(pr)) return pr;
    const repo = rec(pr.repository);
    if (!sameProject(repo.project, ctx)) return NOT_HERE(`pull request ${id}`) as Failure;
    const repoId = str(repo.id);
    if (!repoId) return fail("unexpected response from Azure DevOps") as Failure;
    return { url: artifactUri("pull-request", ctx.projectId, repoId, id), label: `Pull request ${id}: ${oneLine(str(pr.title))} (${oneLine(str(repo.name))})` };
  }
  const repoName = typeof args.repo === "string" ? args.repo.trim() : "";
  if (!repoName) return fail("give the repo's name (repo)") as Failure;
  if (kind === "commit") {
    const sha = typeof args.ref === "string" ? args.ref.trim() : "";
    if (!/^[0-9a-f]{7,40}$/i.test(sha)) return fail("give the commit sha (7–40 hex characters) as ref") as Failure;
    const repo = await projectRepo(repoName, ctx);
    if (isFailure(repo)) return repo;
    const c = await getJson(
      `${api(ctx)}/git/repositories/${encodeURIComponent(repo.id)}/commits/${sha}?api-version=${API_VERSION}`,
      ctx,
      `commit ${sha} was not found in the repo ${repo.name}`,
    );
    if (isFailure(c)) return c;
    const full = str(c.commitId).toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(full) || !full.startsWith(sha.toLowerCase())) return fail("unexpected response from Azure DevOps") as Failure;
    const subject = oneLine(str(c.comment).split("\n")[0] ?? "");
    return { url: artifactUri("commit", ctx.projectId, repo.id, full), label: `Commit ${full.slice(0, 8)}${subject ? `: ${subject}` : ""} (${oneLine(repo.name)})` };
  }
  const branch = (typeof args.ref === "string" ? args.ref.trim() : "").replace(/^refs\/heads\//, "");
  if (!branch || branch.length > 250 || /\s/.test(branch)) return fail("give the branch's name as ref") as Failure;
  const repo = await projectRepo(repoName, ctx);
  if (isFailure(repo)) return repo;
  const refs = await getJson(
    `${api(ctx)}/git/repositories/${encodeURIComponent(repo.id)}/refs?filter=${encodeURIComponent(`heads/${branch}`)}&api-version=${API_VERSION}`,
    ctx,
    `the repo ${repo.name} was not found in the project`,
  );
  if (isFailure(refs)) return refs;
  // The filter is a prefix match: only the exact branch counts.
  const exact = (Array.isArray(refs.value) ? refs.value : []).some((r) => str(rec(r).name) === `refs/heads/${branch}`);
  if (!exact) return fail(`the branch "${branch}" was not found in the repo ${repo.name}`) as Failure;
  return { url: artifactUri("branch", ctx.projectId, repo.id, branch), label: `Branch ${oneLine(branch)} (${oneLine(repo.name)})` };
}

export async function proposeArtifactLink(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const id = parseWorkItemId(args.id);
  if (id === null) return fail("invalid work item id");
  const kind = ARTIFACT_KINDS.find((k) => k === args.kind);
  if (!kind) return fail(`kind must be one of: ${ARTIFACT_KINDS.join(", ")}`);
  const action = args.action ?? "add";
  if (action !== "add" && action !== "remove") return fail("action must be 'add' or 'remove'");

  const found = await existingIds([id], ctx);
  if (!(found instanceof Set)) return found;
  if (!found.has(id)) return notInProjectResult(id);
  const artifact = await resolveArtifact(kind, args, ctx);
  if (isFailure(artifact)) return artifact;

  const item = await getJson(`${api(ctx)}/wit/workitems/${id}?$expand=relations&api-version=${API_VERSION}`, ctx, `work item #${id} was not found in the project`);
  if (isFailure(item)) return item;
  const wanted = artifact.url.toLowerCase();
  const exists = (Array.isArray(item.relations) ? item.relations : []).some(
    (r) => str(rec(r).rel) === "ArtifactLink" && str(rec(r).url).toLowerCase() === wanted,
  );
  if (action === "add" && exists) return fail(`#${id} is already linked to ${artifact.label}`);
  if (action === "remove" && !exists) return fail(`#${id} has no such link to ${artifact.label}`);
  const artifactLinkProposal: ArtifactLinkProposal = { workItemId: id, kind, url: artifact.url, label: artifact.label, action };
  return { ok: true, content: PROPOSAL_SHOWN, artifactLinkProposal };
}
