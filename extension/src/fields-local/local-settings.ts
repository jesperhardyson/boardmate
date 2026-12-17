import type { SseChunk } from "@boardmate/shared";
import { FEATURES, type Feature } from "@boardmate/shared";
import type { FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import type { AdoCaller } from "@boardmate/shared/src/ai/engine/auth/caller";
import { previewPrompt, type PromptPreview } from "@boardmate/shared/src/ai/engine/prompts/prompt-preview";
import { inlineTemplate } from "@boardmate/shared/src/ai/engine/settings/prompt-template-reader";
import { FieldKindService } from "@boardmate/shared/src/ai/engine/workitem/field-types";
import { FieldRolesService } from "@boardmate/shared/src/ai/engine/workitem/field-roles-service";
import { ProjectFieldsService } from "@boardmate/shared/src/ai/engine/workitem/project-fields";
import { TypeAppearanceService } from "@boardmate/shared/src/ai/engine/workitem/type-appearance";
import { TypeDiscoveryService } from "@boardmate/shared/src/ai/engine/workitem/type-discovery";
import { TypeFieldsService } from "@boardmate/shared/src/ai/engine/workitem/type-fields";
import type { FieldRoleRow } from "../api/field-roles-client";
import { parseProjectFields, STANDARD_EDITOR_FIELDS, type ProjectField } from "../api/project-fields-client";
import type { StoredPromptTemplate } from "../prompts/template-store";
import { resolveConnection, type ConnectionStore } from "../ai-connection/connection";
import { requireAdoUrls, type GetAdoUrls, type HostSession } from "../chat-local/local-tools";
import { CONNECTION as T } from "../i18n/en-connection";
import { localCompleteStream, localCompletionReads, type LocalReadsDeps } from "./local-complete";

// The settings pages' reads that /ai/field-roles, /ai/project-fields and /ai/prompt-preview answered, in the browser with
// the user's own token. Nothing here writes: the pages save their own settings as before.

const defaultFetch: typeof fetch = (url, init) => fetch(url, init);

export interface LocalSettingsDeps {
  session: HostSession;
  getToken: () => Promise<string>;
  getAdoUrls: GetAdoUrls;
  extensionId: string;
  /** The admin's field roles; null = none saved (the suggestions apply). */
  readFieldRoles: (projectId: string) => Promise<FieldRoleMapping | null>;
  fetchFn?: typeof fetch;
}

async function callerFor(deps: Pick<LocalSettingsDeps, "session" | "getToken" | "getAdoUrls" | "extensionId">): Promise<AdoCaller> {
  const { session } = deps;
  const ado = await requireAdoUrls(deps.getAdoUrls);
  return {
    token: await deps.getToken(),
    userId: session.user.id,
    org: { id: session.orgId, name: session.orgName },
    ado,
    extensionId: deps.extensionId,
  };
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** The Fields tab's table (GET /ai/field-roles). Error → null, as the client's fetchFieldRoles. */
export async function localFieldRoles(projectId: string, deps: LocalSettingsDeps): Promise<FieldRoleRow[] | null> {
  try {
    const fetchFn = deps.fetchFn ?? defaultFetch;
    const caller = await callerFor(deps);
    const kinds = new FieldKindService({ fetchFn });
    const appearance = new TypeAppearanceService({ fetchFn });
    const discovery = new TypeDiscoveryService({ fetchFn });
    const roles = new FieldRolesService({
      typeFields: new TypeFieldsService({ fetchFn, projectFields: (p, c) => kinds.fields(p, c) }),
      readMapping: (p) => deps.readFieldRoles(p),
      listTypes: async (p, c) => (await appearance.forProject(p, c)).map((a) => a.name),
      typeColors: async (p, c) => Object.fromEntries((await appearance.forProject(p, c)).map((a) => [a.name, a.color])),
      hiddenTypes: (p, c) => discovery.hiddenTypes(p, c),
    });
    const rows = await roles.table(projectId, caller);
    if (!rows) return null;
    // A type color that isn't a hex color is dropped.
    return (rows as FieldRoleRow[]).map((r) => {
      if (r.color === undefined || HEX_COLOR.test(String(r.color))) return r;
      const { color: _drop, ...rest } = r;
      return rest;
    });
  } catch {
    return null;
  }
}

/** The template editor's fields (GET /ai/project-fields); the standard fields on error or an empty list. */
export async function localEditorFields(projectId: string, deps: LocalSettingsDeps): Promise<readonly ProjectField[]> {
  try {
    const fetchFn = deps.fetchFn ?? defaultFetch;
    const kinds = new FieldKindService({ fetchFn });
    const service = new ProjectFieldsService({ fetchFn, projectFields: (p, c) => kinds.fields(p, c) });
    const fields = parseProjectFields(await service.forProject(projectId, await callerFor(deps)));
    return fields.length ? fields : STANDARD_EDITOR_FIELDS;
  } catch {
    return STANDARD_EDITOR_FIELDS;
  }
}

export type LocalPreviewDeps = Omit<LocalReadsDeps, "session"> & Pick<LocalSettingsDeps, "session" | "getToken" | "getAdoUrls">;

/** The test run, part 1: what the model would get. Throws with the reason, so the editor shows it. */
export async function localPromptPreview(projectId: string, workItemId: number, template: StoredPromptTemplate, deps: LocalPreviewDeps): Promise<PromptPreview> {
  const inline = inlineTemplate({ ...template });
  if (!inline) throw new Error("invalid template");
  const [token, adoUrls] = await Promise.all([deps.getToken(), requireAdoUrls(deps.getAdoUrls)]);
  const reads = localCompletionReads(projectId, { ...deps, session: { ...deps.session, token, adoUrls } });
  const preview = await previewPrompt(inline, workItemId, undefined, reads, globalThis.__bmLang ?? "en");
  if (!preview) throw new Error("the work item is not in the project");
  return preview;
}

/**
 * The test run, part 2: the model's answer, never written. It only starts with a connection this user has accepted:
 * the editor has no room for the confirmation card, so it points to where the user can give it.
 */
export async function* localPreviewRun(
  projectId: string,
  workItemId: number,
  template: StoredPromptTemplate,
  signal: AbortSignal,
  deps: LocalPreviewDeps & { store: ConnectionStore },
): AsyncIterable<SseChunk> {
  let resolved;
  try {
    resolved = await resolveConnection(deps.store);
  } catch {
    yield { type: "error", message: T.readFailed };
    return;
  }
  if (resolved.kind !== "ready") {
    yield { type: "error", message: T.previewNeedsConnection };
    return;
  }
  // Stored templates have feature as a string; the request is checked against FEATURES anyway.
  const feature: Feature = (FEATURES as readonly string[]).includes(template.feature) ? (template.feature as Feature) : "trial-run";
  yield* localCompleteStream(
    { projectId, workItemId, feature, fieldContent: "", inlineTemplate: { ...template } },
    { ...deps, connection: resolved.connection, signal },
  );
}
