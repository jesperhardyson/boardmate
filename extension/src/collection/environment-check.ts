import { ADO_API_VERSION } from "@boardmate/shared/src/ado-api";
import { adoReadFetch } from "@boardmate/shared/src/ai/engine/ado-fetch";
import type { AdoUrls } from "@boardmate/shared/src/ai/engine/auth/ado-urls";

export type ProbeState = "ok" | "missing" | "unknown";
/** notLoaded: the probes' code itself couldn't load, so nothing was checked (set by the page, not by a probe). */
export type ProbeReason = "notAllowed" | "network" | "unsupportedVersion" | "notChecked" | "status" | "notLoaded";
export interface ProbeRow {
  state: ProbeState;
  reason?: ProbeReason;
  status?: number;
}
export interface EnvironmentReport {
  reach: ProbeRow;
  search: ProbeRow;
  analytics: ProbeRow;
}
export interface EnvironmentDeps {
  urls: AdoUrls | null;
  getToken: () => Promise<string>;
  fetchFn: typeof fetch;
}

const NOT_CHECKED: ProbeRow = { state: "unknown", reason: "notChecked" };

/** 2xx is ok; a status in `missing` is missing (410 = unsupported Analytics version); 401/403 is unknown, never missing. */
function classify(status: number, missing: readonly number[]): ProbeRow {
  if (status >= 200 && status < 300) return { state: "ok" };
  if (status === 410 && missing.includes(410)) return { state: "missing", reason: "unsupportedVersion" };
  if (missing.includes(status)) return { state: "missing" };
  if (status === 401 || status === 403) return { state: "unknown", reason: "notAllowed" };
  return { state: "unknown", reason: "status", status };
}

async function probe(
  deps: EnvironmentDeps,
  token: string,
  url: string,
  missing: readonly number[],
  init: RequestInit = {},
): Promise<ProbeRow> {
  try {
    const res = await adoReadFetch(deps.fetchFn, url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    });
    // Only the status matters; release the body.
    await res.body?.cancel().catch(() => {});
    return classify(res.status, missing);
  } catch {
    // Network error, timeout, or a redirect that adoFetch refused to follow.
    return { state: "unknown", reason: "network" };
  }
}

/** Probes the collection, Search and Analytics. Never throws; writes nothing. */
export async function checkEnvironment(deps: EnvironmentDeps): Promise<EnvironmentReport> {
  const notChecked = { reach: NOT_CHECKED, search: NOT_CHECKED, analytics: NOT_CHECKED };
  const { urls } = deps;
  if (!urls) return notChecked;
  let token: string;
  try {
    token = await deps.getToken();
  } catch {
    return { ...notChecked, reach: { state: "unknown", reason: "network" } };
  }
  const reach = await probe(deps, token, `${urls.ado}/_apis/projects?$top=1&api-version=${ADO_API_VERSION}`, []);
  if (reach.state !== "ok") return { ...notChecked, reach };
  const [search, analytics] = await Promise.all([
    probe(deps, token, `${urls.search}/_apis/search/workitemsearchresults?api-version=${ADO_API_VERSION}`, [404, 501, 503], {
      method: "POST",
      body: JSON.stringify({ searchText: "boardmate", $top: 1 }),
    }),
    probe(deps, token, `${urls.analytics}/_odata/v4.0-preview/$metadata`, [404, 501, 410]),
  ]);
  return { reach, search, analytics };
}

export function allOk(r: EnvironmentReport): boolean {
  return r.reach.state === "ok" && r.search.state === "ok" && r.analytics.state === "ok";
}
