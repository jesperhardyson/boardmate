import type { FieldRoleMapping } from "@boardmate/shared/src/field-roles";
import type { AdoCaller } from "@boardmate/shared/src/ai/engine/auth/caller";
import { DefaultTeamService } from "@boardmate/shared/src/ai/engine/workitem/default-team";
import { FieldKindService } from "@boardmate/shared/src/ai/engine/workitem/field-types";
import { FieldRolesService } from "@boardmate/shared/src/ai/engine/workitem/field-roles-service";
import { ProjectPathsService } from "@boardmate/shared/src/ai/engine/workitem/project-paths";
import { TypeAppearanceService } from "@boardmate/shared/src/ai/engine/workitem/type-appearance";
import { TypeDiscoveryService } from "@boardmate/shared/src/ai/engine/workitem/type-discovery";
import { TypeFieldsService } from "@boardmate/shared/src/ai/engine/workitem/type-fields";

// The Azure DevOps services, once per page in the browser. Every cache inside is keyed by organization,
// user and project (scopeKey), so one set serves whoever is signed in to the iframe.

export interface LocalServices {
  discovery: TypeDiscoveryService;
  /** The fields' kinds and allowed values per project. */
  kinds: FieldKindService;
  /** Iteration and area paths, 5 minutes per user and project. */
  paths: ProjectPathsService;
  /** The project's default team and name. */
  defaultTeam: DefaultTeamService;
  typeFields: TypeFieldsService;
  appearance: TypeAppearanceService;
  /** The field mapping's roles, with the admin's mapping read by `readMapping` (null or {} = none saved). */
  fieldRoles: (readMapping: (projectId: string) => Promise<FieldRoleMapping | null>) => FieldRolesService;
}

/** The page's fetch, one function for every feature, so they share one set of services. */
export const defaultFetch: typeof fetch = (url, init) => fetch(url, init);

const byFetch = new WeakMap<typeof fetch, LocalServices>();

export function localServices(fetchFn: typeof fetch): LocalServices {
  let s = byFetch.get(fetchFn);
  if (!s) {
    const kinds = new FieldKindService({ fetchFn });
    const typeFields = new TypeFieldsService({ fetchFn, projectFields: (p: string, c: AdoCaller) => kinds.fields(p, c) });
    const appearance = new TypeAppearanceService({ fetchFn });
    s = {
      discovery: new TypeDiscoveryService({ fetchFn }),
      kinds,
      paths: new ProjectPathsService({ fetchFn }),
      defaultTeam: new DefaultTeamService({ fetchFn }),
      typeFields,
      appearance,
      fieldRoles: (readMapping) =>
        new FieldRolesService({ typeFields, readMapping, listTypes: async (p, c) => (await appearance.forProject(p, c)).map((a) => a.name) }),
    };
    byFetch.set(fetchFn, s);
  }
  return s;
}
