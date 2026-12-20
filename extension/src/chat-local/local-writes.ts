import type { CreateWorkItemRequest, CreateWorkItemResponse, ProjectPathsResponse } from "@boardmate/shared";
import type { AdoCaller } from "@boardmate/shared/src/ai/engine/auth/caller";
import { resolveIterationKeyword } from "@boardmate/shared/src/ai/engine/chat/iteration-resolve";
import { checkCreateWorkItemRequest, createProposedWorkItem } from "@boardmate/shared/src/ai/engine/workitem/create-proposed";
import { inPageLanguage } from "../i18n/en-engine";
import type { FieldRole, FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import { defaultFetch, localServices } from "../ai-local/services";
import { t } from "../i18n/en-chat-lazy";
import { requireAdoUrls, type GetAdoUrls } from "./local-tools";

// The hub chat's cards in the browser: creating an approved work item and the path pickers, with the shared checks
// (shared/src/ai/engine/workitem/create-proposed.ts) and the user's own token.

/** The create may have gone through (we don't know). The cards recognize it by the flag, so the chat adds a trace and
 * the user checks before trying again. */
export class MaybeCreatedError extends Error {
  readonly uncertain = true;
}

export interface LocalWritesDeps {
  getToken: () => Promise<string>;
  getAdoUrls: GetAdoUrls;
  orgName: string;
  orgId: string;
  userId: string;
  /** The admin's field mapping (null or {} = none saved). */
  readFieldRoles: (projectId: string) => Promise<FieldRoleMapping | null>;
  fetchFn?: typeof fetch;
}

async function callerFor(deps: LocalWritesDeps): Promise<AdoCaller> {
  const ado = await requireAdoUrls(deps.getAdoUrls);
  return { token: await deps.getToken(), userId: deps.userId, org: { id: deps.orgId, name: deps.orgName }, ado };
}

/**
 * Creates the work item the user approved in the chat's card. Throws an Error with the reason, or a MaybeCreatedError
 * when the work item may have been created (the create was sent and its outcome is unknown), so the user never retries
 * blindly. A failed check before the create (for example the parent check) created nothing and is a plain Error.
 */
export async function localCreateWorkItem(req: CreateWorkItemRequest, deps: LocalWritesDeps): Promise<CreateWorkItemResponse> {
  const check = checkCreateWorkItemRequest(req);
  if (!check.ok) throw new Error(inPageLanguage(check.error));
  const { projectId, proposal } = check;
  const fetchFn = deps.fetchFn ?? defaultFetch;
  const services = localServices(fetchFn);
  const caller = await callerFor(deps);
  const roles = services.fieldRoles(deps.readFieldRoles);
  const result = await createProposedWorkItem(
    proposal,
    {
      listWorkItemTypes: async () => (await services.appearance.forProject(projectId, caller)).map((a) => a.name),
      listPaths: (kind) => services.paths.forProject(projectId, caller, kind),
      resolveRole: (type: string, role: FieldRole) => roles.resolve(projectId, type, role, caller),
    },
    { token: caller.token, projectId, adoBaseUrl: caller.ado.ado, fetchFn },
  );
  if (result.ok) return result.item;
  if (result.maybeCreated) throw new MaybeCreatedError(t("chat.createMaybeCreated"));
  throw new Error(inPageLanguage(result.error));
}

/** The card pickers' paths, and for iterations the default team's current and next sprint. null = free text. */
export async function localProjectPaths(projectId: string, kind: "iteration" | "area", deps: LocalWritesDeps): Promise<ProjectPathsResponse | null> {
  const fetchFn = deps.fetchFn ?? defaultFetch;
  let caller: AdoCaller;
  try {
    caller = await callerFor(deps);
  } catch {
    return null;
  }
  const ctx = { projectId, token: caller.token, adoBaseUrl: caller.ado.ado, fetchFn };
  // The sprint is an enhancement: an error or a missing sprint just gives no value.
  const sprint = (which: "current" | "next") =>
    resolveIterationKeyword(which, ctx).then(
      (r) => (typeof r === "string" ? r : undefined),
      () => undefined,
    );
  const [paths, current, next] = await Promise.all([
    localServices(fetchFn).paths.forProject(projectId, caller, kind).catch(() => null),
    kind === "iteration" ? sprint("current") : undefined,
    kind === "iteration" ? sprint("next") : undefined,
  ]);
  if (!paths) return null;
  return { paths, ...(current ? { current } : {}), ...(next ? { next } : {}) };
}
