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

/** At most this many pages of 1000 (a token that never ends must not loop forever). */
const MAX_PAGES = 50;

/**
 * Gets the organization's project list (ADO Core API) with the user's own
 * token — for the "Selected projects" picker in Organization settings. Pages
 * of 1000, following ADO's x-ms-continuationtoken.
 */
export async function listProjects(deps: ProjectsClientDeps): Promise<AdoProject[]> {
  const fetchFn = deps.fetchFn ?? fetch;
  const token = await deps.getToken();
  const projects: AdoProject[] = [];
  let continuation: string | null = null;
  for (let pageNo = 0; pageNo < MAX_PAGES; pageNo++) {
    const url: string = `${deps.adoBaseUrl}/_apis/projects?api-version=${ADO_API_VERSION}&$top=1000${
      continuation ? `&continuationToken=${encodeURIComponent(continuation)}` : ""
    }`;
    const res: Response = await fetchFn(url, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error", // the token never follows a redirect
    });
    if (!res.ok) throw new Error(`couldn't get the project list (${res.status})`);
    const value = ((await res.json()) as { value?: unknown } | null)?.value;
    if (!Array.isArray(value)) throw new Error("couldn't get the project list (unexpected response)");
    for (const p of value as unknown[]) {
      const { id, name } = (p ?? {}) as { id?: unknown; name?: unknown };
      if (typeof id === "string" && typeof name === "string") projects.push({ id, name });
    }
    continuation = res.headers?.get?.("x-ms-continuationtoken") ?? null;
    if (!continuation) break;
  }
  return projects;
}
