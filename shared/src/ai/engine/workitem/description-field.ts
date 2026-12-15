import { ADO_API_VERSION } from "@boardmate/shared";
import { logError } from "@boardmate/shared/src/ai/log-sink";
import { adoFetch } from "../ado-fetch";
import { pickDescriptionField } from "@boardmate/shared/src/ai/role-fields";

export { pickDescriptionField };

const API_VERSION = ADO_API_VERSION;
export interface DescriptionFieldCtx {
  token: string;
  projectId: string;
  adoBaseUrl: string;
  fetchFn: typeof fetch;
}

/**
 * The type's fields (reference names), or null if the lookup fails. Lets a
 * caller that needs the field list for more than the description field (e.g.
 * /wit/create-work-item and acceptance criteria) fetch it once.
 */
export async function fetchTypeFieldNames(type: string, ctx: DescriptionFieldCtx): Promise<Set<string> | null> {
  try {
    const res = await adoFetch(
      ctx.fetchFn,
      `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wit/workitemtypes/${encodeURIComponent(type)}/fields?api-version=${API_VERSION}`,
      { headers: { Authorization: `Bearer ${ctx.token}` } },
    );
    if (!res.ok) throw new Error(`field lookup returned ${res.status}`);
    const body = (await res.json()) as { value?: { referenceName?: unknown }[] };
    return new Set(
      (body.value ?? []).map((f) => f.referenceName).filter((r): r is string => typeof r === "string"),
    );
  } catch (e) {
    logError("description-field.ts: fetchTypeFieldNames", e);
    return null;
  }
}

/**
 * Chooses which field a generated child item's description is written to,
 * based on the child type's actual fields (process-agnostic — no assumption
 * about type names). Falls back to System.Description if the lookup fails.
 */
export async function resolveDescriptionField(childType: string, ctx: DescriptionFieldCtx): Promise<string> {
  return pickDescriptionField(await fetchTypeFieldNames(childType, ctx));
}
