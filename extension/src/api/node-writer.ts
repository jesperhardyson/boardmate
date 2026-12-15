import { ADO_API_VERSION, type NodeProposal } from "@boardmate/shared";
import { checkNodeProposal, nodePath } from "@boardmate/shared/src/node-proposals";
import { fill, t } from "../i18n/en-node";

// Creates an approved iteration or area directly against ADO with
// the user's token. Lazy chunk (ado-access.ts): only loaded on approve.

export interface NodeWriterDeps {
  adoBaseUrl: string;
  projectId: string;
  getToken: () => Promise<string>;
  fetchFn?: typeof fetch;
}

export interface CreatedNode {
  /** The new node's path (parent\name). */
  path: string;
  /** The node was created but couldn't be added to the team's sprints. */
  teamError?: string;
}

/** Network error (or gateway error) after POST: the node MAY have been created. */
export class NodeMaybeCreatedError extends Error {
  readonly uncertain = true;
}

/** The suggestion was discarded before the POST was sent — nothing was written. */
export class NodeCancelledError extends Error {}

const STRUCTURE = { iteration: "Iterations", area: "Areas" } as const;
/** 502/504: a gateway responded — the call may have reached ADO. */
const MAYBE_CREATED_STATUSES = new Set([502, 504]);
const ADO_MESSAGE_MAX = 300;

async function adoMessage(res: Response): Promise<string | null> {
  const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
  const m = typeof body?.message === "string" ? body.message.trim() : "";
  if (m === "") return null;
  return m.length > ADO_MESSAGE_MAX ? `${m.slice(0, ADO_MESSAGE_MAX)}…` : m;
}

async function postJson(deps: NodeWriterDeps, url: string, body: unknown, token: string): Promise<Response> {
  return (deps.fetchFn ?? fetch)(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error", // the token never follows a redirect
  });
}

/** The parent's path under the root as URL segments ("Project\A\B" → "/A/B"). */
function parentSegments(parentPath: string): string {
  return parentPath
    .split("\\")
    .filter(Boolean)
    .slice(1)
    .map((s) => `/${encodeURIComponent(s)}`)
    .join("");
}

/**
 * Adds the new iteration to the team's sprints. Errors never throw — the node
 * already exists — but are returned as text.
 */
async function addToTeam(deps: NodeWriterDeps, team: string, identifier: unknown, token: string): Promise<string | undefined> {
  if (typeof identifier !== "string" || identifier === "") return fill(t("chat.nodeTeamFailed"), { error: t("chat.nodeUnexpected") });
  let res: Response;
  try {
    res = await postJson(
      deps,
      `${deps.adoBaseUrl}/${encodeURIComponent(deps.projectId)}/${encodeURIComponent(team)}/_apis/work/teamsettings/iterations?api-version=${ADO_API_VERSION}`,
      { id: identifier },
      token,
    );
  } catch {
    return fill(t("chat.nodeTeamFailed"), { error: t("chat.nodeNoResponse") });
  }
  if (res.ok) return undefined;
  const error = res.status === 401 || res.status === 403 ? t("chat.nodeForbidden") : ((await adoMessage(res)) ?? `status ${res.status}`);
  return fill(t("chat.nodeTeamFailed"), { error });
}

/**
 * Creates the node: `POST classificationnodes/{Iterations|Areas}/{parent under the root}`
 * with `{ name, attributes? }`, and with addToTeam (iteration, known team) also
 * `POST {team}/_apis/work/teamsettings/iterations` with the node's identifier.
 * `beforeSend` is called synchronously right before the POST; if it says no, nothing is sent
 * (Discard while the approval was being prepared).
 */
export async function createNode(
  proposal: NodeProposal,
  opts: { team?: string; beforeSend?: () => boolean },
  deps: NodeWriterDeps,
): Promise<CreatedNode> {
  const check = checkNodeProposal(proposal);
  if (!check.ok) throw new Error(check.message);
  const p = check.proposal;
  const token = await deps.getToken();
  const url =
    `${deps.adoBaseUrl}/${encodeURIComponent(deps.projectId)}/_apis/wit/classificationnodes/${STRUCTURE[p.kind]}` +
    `${parentSegments(p.parentPath)}?api-version=${ADO_API_VERSION}`;
  const body: { name: string; attributes?: { startDate: string; finishDate: string } } = { name: p.name };
  if (p.startDate && p.finishDate) {
    body.attributes = { startDate: `${p.startDate}T00:00:00Z`, finishDate: `${p.finishDate}T00:00:00Z` };
  }
  if (opts.beforeSend && !opts.beforeSend()) throw new NodeCancelledError(t("chat.nodeCancelled"));

  let res: Response;
  try {
    res = await postJson(deps, url, body, token);
  } catch {
    throw new NodeMaybeCreatedError(t("chat.nodeMaybeCreated"));
  }
  if (!res.ok) {
    if (MAYBE_CREATED_STATUSES.has(res.status)) throw new NodeMaybeCreatedError(t("chat.nodeMaybeCreated"));
    if (res.status === 401 || res.status === 403) throw new Error(t("chat.nodeForbidden"));
    if (res.status === 409) throw new Error(t("chat.nodeExists"));
    throw new Error((await adoMessage(res)) ?? fill(t("chat.nodeCreateFailed"), { status: String(res.status) }));
  }
  const created = (await res.json().catch(() => null)) as { identifier?: unknown } | null;
  const out: CreatedNode = { path: nodePath(p) };
  if (p.kind === "iteration" && p.addToTeam && opts.team) {
    const teamError = await addToTeam(deps, opts.team, created?.identifier, token);
    if (teamError) out.teamError = teamError;
  }
  return out;
}
