// The chat's insight cards ("ado-insight"): Analytics charts (velocity, burndown, flow) and wiki page suggestions.
// The engine builds these payloads from Azure DevOps reads; the lazy cards check them again with the functions
// below. Model text never becomes markup: everything is shown as text. Imported by path (never via the shared
// index), so no initial script carries it.

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rec = (x: unknown): Record<string, unknown> | null =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
const isText = (x: unknown, max: number): x is string => typeof x === "string" && x.trim() !== "" && x.length <= max;
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

// ---- Charts ---------------------------------------------------------------------------------------------------

/** At most this many points (labels) in a chart: a sprint's days or a few months of weeks. */
export const MAX_CHART_POINTS = 31;
/** At most this many series (one axis, the same unit): e.g. remaining and the ideal line. */
export const MAX_CHART_SERIES = 3;
const MAX_LABEL = 40;
const MAX_VALUE = 10_000_000;

/** The `analytics-chart` chunk: a compact chart with one axis. The tool's table is the text fallback. */
export interface InsightChart {
  kind: "bar" | "line";
  title: string;
  /** The axis's unit, e.g. "points", "items", "hours", "days". */
  unit: string;
  labels: string[];
  /** One value per label; null = no data for that point. */
  series: { name: string; values: (number | null)[] }[];
}

/** A valid chart, otherwise null. Values are finite, non-negative and capped; every series fits the labels. */
export function checkInsightChart(x: unknown): InsightChart | null {
  const o = rec(x);
  if (!o || (o.kind !== "bar" && o.kind !== "line") || !isText(o.title, 120) || !isText(o.unit, 20)) return null;
  if (!Array.isArray(o.labels) || o.labels.length === 0 || o.labels.length > MAX_CHART_POINTS) return null;
  if (!o.labels.every((l) => typeof l === "string" && l.length <= MAX_LABEL)) return null;
  const labels = (o.labels as string[]).map(oneLine);
  if (!Array.isArray(o.series) || o.series.length === 0 || o.series.length > MAX_CHART_SERIES) return null;
  const series: InsightChart["series"] = [];
  for (const s of o.series) {
    const r = rec(s);
    if (!r || !isText(r.name, 60) || !Array.isArray(r.values) || r.values.length !== labels.length) return null;
    const ok = r.values.every((v) => v === null || (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_VALUE));
    if (!ok) return null;
    series.push({ name: oneLine(r.name), values: r.values as (number | null)[] });
  }
  return { kind: o.kind, title: oneLine(o.title), unit: oneLine(o.unit), labels, series };
}

// ---- Wiki pages -----------------------------------------------------------------------------------------------

/** The longest page the chat writes (the whole page, after append). */
export const MAX_WIKI_PAGE_CHARS = 60_000;
/** ADO's limit per page name (path segment). */
export const MAX_WIKI_SEGMENT = 235;
const MAX_WIKI_PATH = 1000;
const MAX_DIFF_LINES = 400;
const MAX_DIFF_LINE = 500;

export type WikiPageMode = "create" | "update" | "append";
export const WIKI_PAGE_MODES: readonly WikiPageMode[] = ["create", "update", "append"];

/** Why a wiki page path is invalid, or null when it is valid: "/A/B", no "..", no empty or padded segments,
 * none of ADO's reserved characters, each segment ≤ 235 characters. */
export function wikiPathError(path: unknown): string | null {
  if (typeof path !== "string" || !path.startsWith("/") || path.length > MAX_WIKI_PATH) {
    return "the page path must start with / (e.g. /Release notes/Sprint 12)";
  }
  const segments = path.slice(1).split("/");
  for (const s of segments) {
    if (s === "" || s !== s.trim()) return "the page path has an empty or padded segment";
    if (s === ".." || s.startsWith(".")) return "a page name cannot start with a period";
    if (s.length > MAX_WIKI_SEGMENT) return `a page name is longer than ${MAX_WIKI_SEGMENT} characters`;
    if (/[\u0000-\u001f\u007f\\#?*:<>|"]/.test(s)) return "a page name cannot contain \\ # ? * : < > | \" or line breaks";
  }
  return null;
}

/** The `wiki-page-proposal` chunk: create, replace or append to a page in one of the project's wikis. */
export interface WikiPageProposal {
  wikiId: string;
  wikiName: string;
  path: string;
  mode: WikiPageMode;
  /** The page's whole new content (markdown), written as is after approval. */
  content: string;
  /** The ETag of the engine's read (update, append): the write sends it as If-Match, so a page that changed since
   * is never overwritten. Missing for create. */
  etag?: string;
  /** A code wiki's branch (versionDescriptor); missing for the project wiki. */
  version?: string;
  /** What the card shows: lines prefixed "+" (added), "-" (removed), " " (unchanged) or "~" (lines left out). */
  diff: string[];
}

/** A valid wiki page suggestion, otherwise null. */
export function checkWikiPageProposal(x: unknown): WikiPageProposal | null {
  const o = rec(x);
  if (!o || typeof o.wikiId !== "string" || !GUID.test(o.wikiId) || !isText(o.wikiName, 200)) return null;
  if (wikiPathError(o.path) !== null || !WIKI_PAGE_MODES.includes(o.mode as WikiPageMode)) return null;
  if (!isText(o.content, MAX_WIKI_PAGE_CHARS)) return null;
  const mode = o.mode as WikiPageMode;
  // The ETag goes into a header: printable ASCII only, never a line break.
  const etagOk = typeof o.etag === "string" && /^[\x21-\x7e]{1,256}$/.test(o.etag);
  if (mode === "create" ? o.etag !== undefined : !etagOk) return null;
  if (o.version !== undefined && !(typeof o.version === "string" && /^[\w./-]{1,250}$/.test(o.version))) return null;
  if (!Array.isArray(o.diff) || o.diff.length > MAX_DIFF_LINES) return null;
  if (!o.diff.every((l) => typeof l === "string" && l.length <= MAX_DIFF_LINE && /^[+\- ~]/.test(l))) return null;
  return {
    wikiId: o.wikiId,
    wikiName: oneLine(o.wikiName),
    path: o.path as string,
    mode,
    content: o.content,
    ...(mode === "create" ? {} : { etag: o.etag as string }),
    ...(typeof o.version === "string" ? { version: o.version } : {}),
    diff: o.diff as string[],
  };
}
