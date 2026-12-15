import { checkCreateProposal, type CreateProposal, type CreateWorkItemResponse } from "@boardmate/shared";
import { markdownToHtml } from "@boardmate/shared/src/markdown-html";
import { logError } from "../../log-sink";
import { ADO_NOT_RESPONDING } from "../ado-fetch";
import { acceptanceFieldFor, descriptionFieldFor, type ResolveRole } from "../../role-fields";
import { settleWithin } from "../settle-within";
import { PARENT_CHILD_REF_NAME, postNewWorkItem, relationOp, workItemApiUrl, type CreateCtx, type PatchOp } from "./create-work-item";
import { fetchTypeFieldNames } from "./description-field";
import { AdoUnavailableError, parentInProject } from "./parent-context";

// Creates ONE work item from an approved chat suggestion, only after the user clicks Create in the card. Everything is
// checked again here, because neither the caller nor the model behind the suggestion is trusted. The user's own token,
// never a service identity.

/** A refusal with an HTTP-style status. */
export interface CreateRefusal {
  ok: false;
  status: number;
  error: string;
  /**
   * The create request was sent and its outcome is unknown (a network error, a 5xx or an unreadable 2xx): the work
   * item MAY have been created. Not the status: a failed check before the create is a 502 too, and created nothing.
   */
  maybeCreated?: true;
}

export type CreateProposedResult = { ok: true; item: CreateWorkItemResponse } | CreateRefusal;

export interface CreateProposedReads {
  /** The project's type names. Empty list or timeout = unknown: the type is accepted and ADO decides. */
  listWorkItemTypes: () => Promise<string[]>;
  /** The project's iteration/area paths. Missing, error or timeout = unknown: the path is accepted and ADO decides. */
  listPaths?: (kind: "iteration" | "area") => Promise<string[]>;
  /** The field mapping's roles. Missing = the standard fields. */
  resolveRole?: ResolveRole;
  /** How long the type and path checks may wait (ms). */
  typeCheckTimeoutMs?: number;
}

const TYPE_CHECK_TIMEOUT_MS = 1500;

const ADO_THROTTLED = "Azure DevOps is limiting requests right now — nothing was created. Try again in a moment.";
const MAYBE_CREATED = "The work item may have been created — check in Azure DevOps before you try again.";

/** The request's project and the checked suggestion, or a 400. */
export function checkCreateWorkItemRequest(body: unknown): { ok: true; projectId: string; proposal: CreateProposal } | CreateRefusal {
  const projectId = (body as { projectId?: unknown } | null)?.projectId;
  if (typeof projectId !== "string" || projectId === "") return { ok: false, status: 400, error: "invalid request" };
  const check = checkCreateProposal(body);
  if (!check.ok) return { ok: false, status: 400, error: check.error };
  return { ok: true, projectId, proposal: check.proposal };
}

/** ADO's error status → our status + an understandable message (ADO's own text is never shown). */
function adoError(status: number): CreateRefusal {
  // Iteration and area can be changed in the card.
  if (status === 400) return { ok: false, status: 400, error: "Azure DevOps rejected the work item — check the type, parent, iteration and area in the card." };
  if (status === 401 || status === 403) return { ok: false, status: 403, error: "you do not have permission to create work items in this project" };
  if (status === 404) return { ok: false, status: 400, error: "the type, the parent or the project was not found in Azure DevOps" };
  // Rejected before anything was created: 503 with our own text, so that the client does NOT say "may have been created".
  if (status === 429) return { ok: false, status: 503, error: ADO_THROTTLED };
  return { ok: false, status: 502, error: ADO_NOT_RESPONDING };
}

const PATH_LABEL = { iteration: "The iteration", area: "The area" } as const;

/** The path in ADO's casing if it exists in the project; the value as it is if the list is unknown; otherwise an error. */
async function canonicalPath(
  reads: CreateProposedReads,
  kind: "iteration" | "area",
  value: string,
): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  if (!reads.listPaths) return { ok: true, path: value };
  let pending: Promise<string[]>;
  try {
    pending = reads.listPaths(kind);
  } catch {
    return { ok: true, path: value };
  }
  const paths = await settleWithin(pending, reads.typeCheckTimeoutMs ?? TYPE_CHECK_TIMEOUT_MS);
  if (!Array.isArray(paths) || paths.length === 0) return { ok: true, path: value };
  const hit = paths.find((p) => p.toLowerCase() === value.toLowerCase());
  if (hit !== undefined) return { ok: true, path: hit };
  return { ok: false, error: `${PATH_LABEL[kind]} "${value}" is not in the project — choose an existing path in the card or clear the field.` };
}

const stringOr = (x: unknown, fallback: string): string => (typeof x === "string" ? x : fallback);

/**
 * Checks the suggestion against the project (type, paths, the parent in THIS project, the acceptance criteria field)
 * and creates it. The caller has already checked the request (checkCreateWorkItemRequest) and that the project is on.
 * `proposal` is not changed.
 */
export async function createProposedWorkItem(input: CreateProposal, reads: CreateProposedReads, ctx: CreateCtx): Promise<CreateProposedResult> {
  const proposal: CreateProposal = { ...input };
  const timeout = reads.typeCheckTimeoutMs ?? TYPE_CHECK_TIMEOUT_MS;

  // Short timeout: a cold type cache must not hold up the creation — then ADO decides.
  let typesPending: Promise<string[]>;
  try {
    typesPending = reads.listWorkItemTypes();
  } catch {
    typesPending = Promise.resolve([]);
  }
  const types = (await settleWithin(typesPending, timeout)) ?? [];
  // Case-insensitive matching; ADO's own casing is used from here on (URL, patch).
  const canonical = types.find((x) => x.toLowerCase() === proposal.type.toLowerCase());
  if (canonical !== undefined) proposal.type = canonical;
  if (types.length > 0 && canonical === undefined) {
    return { ok: false, status: 400, error: `the type "${proposal.type}" is not in the project. Valid types: ${types.join(", ")}` };
  }

  // Iteration/area may have been changed in the card: only existing paths (ADO's casing).
  const pathChecks = await Promise.all(
    (
      [
        ["iteration", "iterationPath"],
        ["area", "areaPath"],
      ] as const
    ).map(async ([kind, key]) => {
      const value = proposal[key];
      if (value === undefined) return null;
      const r = await canonicalPath(reads, kind, value);
      if (r.ok) proposal[key] = r.path;
      return r.ok ? null : r.error;
    }),
  );
  const pathError = pathChecks.find((e) => e !== null);
  if (pathError) return { ok: false, status: 400, error: pathError };

  // The parent link is only written to a work item in THIS project (owner decision 2026-10-27): the relation URL
  // carries the project, but ADO resolves the id org-wide. Checked right before the write with a project-scoped
  // WIQL; another project's parent looks exactly like a missing one.
  if (proposal.parentId !== undefined) {
    let found: boolean;
    try {
      found = await parentInProject(proposal.parentId, ctx);
    } catch (e) {
      if (e instanceof AdoUnavailableError) return adoError(e.status);
      logError("create-proposed.ts: parent check", e);
      return { ok: false, status: 502, error: ADO_NOT_RESPONDING };
    }
    if (!found) {
      return {
        ok: false,
        status: 400,
        error: `The parent #${proposal.parentId} was not found in this project — nothing was created. Choose a parent in this project.`,
      };
    }
  }

  // Paths and texts only go as JSON Patch values — never in WIQL or URLs.
  const patch: PatchOp[] = [{ op: "add", path: "/fields/System.Title", value: proposal.title }];
  // The type's field list is fetched once (the description field + does the AC field exist?).
  // Failed lookup (null) → System.Description, and ADO decides on AC.
  const typeFields =
    proposal.description !== undefined || proposal.acceptanceCriteria !== undefined ? await fetchTypeFieldNames(proposal.type, ctx) : null;
  const acField = proposal.acceptanceCriteria !== undefined ? await acceptanceFieldFor(proposal.type, reads.resolveRole, typeFields) : null;
  if (proposal.acceptanceCriteria !== undefined && acField === null) {
    // Never drop the user's text silently — ask them to remove it in the card.
    return { ok: false, status: 400, error: `The type ${proposal.type} has no field for acceptance criteria — remove them in the card and try again.` };
  }
  if (proposal.description !== undefined) {
    const field = await descriptionFieldFor(proposal.type, reads.resolveRole, typeFields);
    patch.push({ op: "add", path: `/fields/${field}`, value: markdownToHtml(proposal.description) });
  }
  if (proposal.acceptanceCriteria !== undefined) {
    patch.push({ op: "add", path: `/fields/${acField}`, value: markdownToHtml(proposal.acceptanceCriteria) });
  }
  if (proposal.iterationPath !== undefined) patch.push({ op: "add", path: "/fields/System.IterationPath", value: proposal.iterationPath });
  if (proposal.areaPath !== undefined) patch.push({ op: "add", path: "/fields/System.AreaPath", value: proposal.areaPath });
  if (proposal.parentId !== undefined) {
    patch.push(relationOp(PARENT_CHILD_REF_NAME, workItemApiUrl(ctx.adoBaseUrl, ctx.projectId, proposal.parentId)));
  }

  let res: Response;
  try {
    res = await postNewWorkItem(ctx, proposal.type, patch);
  } catch (e) {
    // Network error: the call may have reached ADO before the connection broke. Warn about duplicates.
    logError("create-proposed.ts: create POST", e);
    return { ok: false, status: 502, error: MAYBE_CREATED, maybeCreated: true };
  }
  if (!res.ok) {
    const refusal = adoError(res.status);
    // A 5xx from the create itself: the request may have reached ADO.
    return refusal.status === 502 ? { ...refusal, maybeCreated: true } : refusal;
  }

  let item: { id?: unknown; fields?: Record<string, unknown> } | null;
  try {
    item = (await res.json()) as typeof item;
  } catch (e) {
    logError("create-proposed.ts: create response parse", e);
    item = null;
  }
  const id = item?.id;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
    // ADO answered 2xx — the work item MAY have been created; warn before the user tries again.
    return {
      ok: false,
      status: 502,
      error: "the work item may have been created but the response could not be parsed — check in Azure DevOps before you try again",
      maybeCreated: true,
    };
  }
  const fields = item?.fields ?? {};
  return {
    ok: true,
    item: {
      id,
      title: stringOr(fields["System.Title"], proposal.title),
      type: stringOr(fields["System.WorkItemType"], proposal.type),
      state: stringOr(fields["System.State"], ""),
    },
  };
}
