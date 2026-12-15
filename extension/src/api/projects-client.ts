import { ADO_API_VERSION } from "@boardmate/shared";
export interface AdoProject {
  id: string;
  name: string;
}

export interface ProjectsClientDeps {
  adoBaseUrl: string;
  getToken: () => Promise<string>;
  fetchFn?: typeof fetch;
}

/**
 * Gets the organization's project list (ADO Core API) with the user's own
 * token — for the "Selected projects" picker in Organization settings.
 */
export async function listProjects(deps: ProjectsClientDeps): Promise<AdoProject[]> {
  const fetchFn = deps.fetchFn ?? fetch;
  const token = await deps.getToken();
  const res = await fetchFn(`${deps.adoBaseUrl}/_apis/projects?api-version=${ADO_API_VERSION}&$top=1000`, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error", // the token never follows a redirect
  });
  if (!res.ok) throw new Error(`couldn't get the project list (${res.status})`);
  const body = (await res.json()) as { value: { id: string; name: string }[] };
  return body.value.map((p) => ({ id: p.id, name: p.name }));
}
