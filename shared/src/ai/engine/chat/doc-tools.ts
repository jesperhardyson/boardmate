import { sourceKey, type SourceRef } from "@boardmate/shared";
import type { DocHit } from "../docs/doc-types";
import { parseWikiRef } from "../docs/wiki-source";
import { parseWikiUrl } from "../docs/wiki-url";
import { parseRepoRef } from "../docs/repo-source";
import { logError } from "@boardmate/shared/src/ai/log-sink";
import type { DocBudget, ToolExecContext, ToolResult } from "./tool-common";

// search_docs and get_doc: the project's wiki and md in repos. The sources make the
// calls themselves with the user's token; here enabled sources are chosen, duplicates are removed,
// the hits are reranked and the sources (SourceRef) are picked out for the sources chunk.

/** At most this many hits to the model. */
export const DOC_SEARCH_TOP_CAP = 8;
export const DOC_SEARCH_TOP_DEFAULT = 5;
/** This many hits are fetched per source, so the reranking has something to choose from. */
const DOC_SEARCH_PER_SOURCE = 10;
/** The reranking only accepts this many passages (reranker.ts). */
const RERANK_MAX = 20;
const MAX_QUERY_CHARS = 200;
const MAX_FIELD_CHARS = 200;
/** At most this many characters of document content per turn (the sum of get_doc and
 * search_ado_docs). Protects the model's context window. search_docs snippets do not count
 * against the budget, but are limited in other ways (at most 8 hits × 300 characters
 * per call, so roughly 8 × 8 × 300 characters per turn). */
export const DOC_TURN_BUDGET_CHARS = 24000;
/** Read budget for a turn; created once per call by the chat route's loop. */
export function newDocBudget(): DocBudget {
  return { remaining: DOC_TURN_BUDGET_CHARS };
}

export const BASIC_SEARCH_NOTE =
  "Full-text search is not configured in Azure DevOps — a simpler search was used (titles, paths and " +
  "the content of a selection of pages).";
export const TRANSIENT_SEARCH_NOTE = "Full-text search did not respond right now — a simpler search was used.";
export const EMPTY_SEARCH_NOTE =
  "Full-text search returned no hits (the index may be behind) — titles and content of a selection of pages were " +
  "searched directly.";
export const NO_DOC_HITS_NOTE =
  "No hits. Try once more with other keywords or synonyms; otherwise say that you did not find it in " +
  "the project's documentation.";
const NOT_ENABLED =
  "The wiki and repo documentation are turned off for the project. A project administrator can turn them on under " +
  "Sources in Boardmate's project settings.";
const NO_DOCS = "the project's documentation is not available right now";
const INVALID_REF = "invalid ref — use a ref exactly as search_docs returned it";
const BUDGET_SPENT =
  "the read budget for this answer is used up — answer based on what has already been read, or ask the user for a narrower question";
const SEARCH_FAILED = "the search could not run right now (temporary error)";

const NO_ADO_HIT = "no hit in the documentation — tell the user that instead of guessing";
/** BM25 gives this many candidates to the reranking. */
const ADO_CANDIDATES = 20;
export const ADO_SEARCH_TOP_CAP = 5;
/** This many of the best ADO hits get the section's text (not just the excerpt), at most this many characters
 * each: a procedure ("how do I create …") rarely fits in 300 characters. */
export const ADO_FULL_HITS = 2;
export const ADO_HIT_TEXT_CHARS = 1500;
/** get_ado_doc: at most this many characters per section and this many of the page's other headings. */
export const ADO_DOC_CHARS = 6000;
const ADO_DOC_OTHERS = 20;
const NO_ADO_DOC =
  "found no such section in Microsoft's documentation — search with search_ado_docs and then read a hit with its source_key";
/** Told to the model (and on to the user) when the repo documentation is turned off. */
export const REPO_DOCS_OFF_NOTE =
  "Repo documentation is turned off for the project. A project administrator can turn it on under " +
  "Sources in Boardmate's project settings.";
const WIKI_OFF_NOTE =
  "The wiki is turned off for the project. A project administrator can turn it on under Sources in " +
  "Boardmate's project settings.";

const SOURCE_LABEL = { wiki: "The wiki", repo: "The repo documentation" } as const;

/** detail: the section's heading (Microsoft's documentation) or the page's/file's path (wiki, repo). */
function toSourceRef(kind: SourceRef["kind"], title: string, url: string, detail?: string): SourceRef {
  const d = detail?.trim().slice(0, MAX_FIELD_CHARS);
  return { key: sourceKey(url), kind, title, url, ...(d && d !== title ? { detail: d } : {}) };
}

/** Repo + file path (case-insensitive), or null if the hit lacks them. */
function dedupKey(h: DocHit): string | null {
  return h.repoId && h.repoPath ? `${h.repoId.toLowerCase()}\n${h.repoPath.toLowerCase()}` : null;
}

/** The reranking's order (index in the first 20), then the rest in original order. */
export function applyOrder<T>(hits: T[], order: number[] | null): T[] {
  if (!order) return hits;
  const limit = Math.min(hits.length, RERANK_MAX);
  const used = new Set<number>();
  const out: T[] = [];
  for (const i of order) {
    if (Number.isInteger(i) && i >= 0 && i < limit && !used.has(i)) {
      used.add(i);
      out.push(hits[i]);
    }
  }
  hits.forEach((h, i) => {
    if (!used.has(i)) out.push(h);
  });
  return out;
}

function parseTop(raw: unknown): number {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return DOC_SEARCH_TOP_DEFAULT;
  return Math.min(DOC_SEARCH_TOP_CAP, Math.max(1, Math.floor(n)));
}

export async function searchDocs(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const docs = ctx.docs;
  if (!docs) return { ok: false, content: NO_DOCS };
  const query = typeof args.query === "string" ? args.query.trim().slice(0, MAX_QUERY_CHARS) : "";
  if (!query) return { ok: false, content: "specify what to search for (query)" };
  const top = parseTop(args.top);

  const enabled = (["wiki", "repo"] as const).filter((s) => (s === "wiki" ? docs.caps.wiki : docs.caps.repoDocs));
  if (enabled.length === 0) return { ok: false, content: NOT_ENABLED };

  const outcomes = await Promise.all(
    enabled.map(async (s) => {
      try {
        return await docs[s].search(query, ctx, docs.userId, DOC_SEARCH_PER_SOURCE);
      } catch (e) {
        logError(`doc-tools: search ${s}`, e);
        return { ok: false as const, result: { ok: false, content: SEARCH_FAILED } };
      }
    }),
  );

  const notes: string[] = [];
  const found: DocHit[] = [];
  let basic = false;
  let emptySearch = false;
  let transient = false;
  let failure: ToolResult | undefined;
  outcomes.forEach((o, i) => {
    if (o.ok) {
      if (o.mode === "basic" && o.emptySearch) emptySearch = true;
      else if (o.mode === "basic") basic = true;
      if (o.transient) transient = true;
      if (o.notes) notes.push(...o.notes);
      found.push(...o.hits);
    } else {
      failure ??= o.result;
      notes.push(`${SOURCE_LABEL[enabled[i]]} could not be searched: ${o.result.content}`);
    }
  });
  // No source responded: the error, never an empty list as if nothing existed.
  if (failure && outcomes.every((o) => !o.ok)) return failure;
  if (basic) notes.unshift(transient ? TRANSIENT_SEARCH_NOTE : BASIC_SEARCH_NOTE);
  else if (emptySearch) notes.unshift(EMPTY_SEARCH_NOTE);

  // The same file via the code wiki and the repo is shown once, as wiki.
  const wikiKeys = new Set(found.filter((h) => h.source === "wiki").map(dedupKey).filter((k) => k !== null));
  const unique = found.filter((h) => {
    const key = h.source === "repo" ? dedupKey(h) : null;
    return key === null || !wikiKeys.has(key);
  });

  const order = await docs.reranker.rank(
    query,
    unique.slice(0, RERANK_MAX).map((h) => `${h.title}\n${h.snippet}`),
    "multi",
  );
  const hits = applyOrder(unique, order).slice(0, top);
  if (hits.length === 0) notes.push(NO_DOC_HITS_NOTE);

  const body = {
    mode: basic || emptySearch ? "basic" : "search",
    ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
    hits: hits.map((h) => ({
      ref: h.ref,
      source: h.source,
      title: h.title.slice(0, MAX_FIELD_CHARS),
      path: h.path.slice(0, MAX_FIELD_CHARS),
      snippet: h.snippet,
      source_key: sourceKey(h.url),
    })),
  };
  return {
    ok: true,
    content: JSON.stringify(body),
    sources: hits.map((h) => toSourceRef(h.source, h.title, h.url, h.path)),
  };
}

/** Search Microsoft's Azure DevOps Services documentation: BM25 (20), reranking (English), top min(top, 5). */
export async function searchAdoDocs(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const docs = ctx.docs;
  const index = docs?.adoDocs;
  if (!docs || !index || !docs.caps.adoDocs) return { ok: false, content: NO_DOCS };
  const query = typeof args.query === "string" ? args.query.trim().slice(0, MAX_QUERY_CHARS) : "";
  if (!query) return { ok: false, content: "specify what to search for (query)" };
  if (docs.budget.remaining <= 0) return { ok: false, content: BUDGET_SPENT };
  const top = Math.min(parseTop(args.top), ADO_SEARCH_TOP_CAP);

  const candidates = index.search(query, ADO_CANDIDATES);
  if (candidates.length === 0) return { ok: false, content: NO_ADO_HIT };
  const order = await docs.reranker.rank(
    query,
    candidates.map((h) => `${h.title} — ${h.heading}\n${h.snippet}`),
    "en",
  );
  const picked = applyOrder(candidates, order);
  const hits = picked.slice(0, top).map((h, i) => {
    // The best hits get the section's text (a procedure rarely fits in the excerpt), the others the excerpt.
    // Everything counts against the turn's shared read budget.
    const full = i < ADO_FULL_HITS && h.text.length > h.snippet.length;
    const wanted = full ? h.text.slice(0, ADO_HIT_TEXT_CHARS) : h.snippet;
    const body = wanted.slice(0, Math.max(0, docs.budget.remaining));
    docs.budget.remaining -= body.length;
    return { h, full, body, truncated: full && body.length < h.text.length };
  });
  return {
    ok: true,
    content: JSON.stringify({
      hits: hits.map(({ h, full, body, truncated }) => ({
        title: h.title.slice(0, MAX_FIELD_CHARS),
        heading: h.heading.slice(0, MAX_FIELD_CHARS),
        ...(full ? { text: body, ...(truncated ? { truncated: true } : {}) } : { snippet: body }),
        source_key: sourceKey(h.url),
      })),
    }),
    sources: hits.map(({ h }) => toSourceRef("msdocs", h.title, h.url, h.heading)),
  };
}

/** Reads a section from Microsoft's documentation: source key from an earlier hit, title/heading or
 * learn url. Only looked up in the built-in index — never a network call or an arbitrary address. */
export async function getAdoDoc(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const docs = ctx.docs;
  const index = docs?.adoDocs;
  if (!docs || !index || !docs.caps.adoDocs) return { ok: false, content: NO_DOCS };
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, MAX_QUERY_CHARS) : undefined);
  const lookup = { sourceKey: str(args.source_key), title: str(args.title), url: str(args.url) };
  if (!lookup.sourceKey && !lookup.title && !lookup.url) return { ok: false, content: "specify source_key or title" };
  if (docs.budget.remaining <= 0) return { ok: false, content: BUDGET_SPENT };
  const section = index.read(lookup);
  if (!section) return { ok: false, content: NO_ADO_DOC };
  const capped = section.text.slice(0, ADO_DOC_CHARS);
  const content = capped.slice(0, Math.max(0, docs.budget.remaining));
  docs.budget.remaining -= content.length;
  return {
    ok: true,
    content: JSON.stringify({
      title: section.title.slice(0, MAX_FIELD_CHARS),
      heading: section.heading.slice(0, MAX_FIELD_CHARS),
      content,
      truncated: content.length < section.text.length,
      source_key: sourceKey(section.url),
      // The page's other sections: read them with their source_key when the question requires it.
      other_sections: section.others.slice(0, ADO_DOC_OTHERS).map((o) => ({
        heading: o.heading.slice(0, MAX_FIELD_CHARS),
        source_key: sourceKey(o.url),
      })),
    }),
    sources: [toSourceRef("msdocs", section.title, section.url, section.heading)],
  };
}

/** Overview of the project's documentation sources ("what is in our repos/wiki?"): wikis with page counts and
 * repos with .md file counts, the same cached lists as the settings' "Found in the project". Only names and
 * counts, never content. A turned-off source is not listed; instead the model gets exactly what the user should do. */
export async function listDocSources(_args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const docs = ctx.docs;
  if (!docs) return { ok: false, content: NO_DOCS };
  const { wiki, repoDocs } = docs.caps;
  const safe = async <T>(what: string, fn: () => Promise<T | null>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      logError(`doc-tools: overview ${what}`, e);
      return null;
    }
  };
  const [wikis, repos] = await Promise.all([
    wiki ? safe("wiki", () => docs.wiki.overview(ctx, docs.userId)) : Promise.resolve(null),
    repoDocs ? safe("repo", () => docs.repo.overview(ctx, docs.userId)) : Promise.resolve(null),
  ]);
  const notes: string[] = [];
  if (!wiki) notes.push(WIKI_OFF_NOTE);
  else if (wikis === null) notes.push("The wiki list could not be read right now (temporary error or missing permission).");
  if (!repoDocs) notes.push(REPO_DOCS_OFF_NOTE);
  else if (repos === null) notes.push("The repo list could not be read right now (temporary error or missing permission).");
  return {
    ok: true,
    content: JSON.stringify({
      ...(wiki && wikis
        ? {
            wikis: wikis.map((w) => ({
              name: w.name.slice(0, MAX_FIELD_CHARS),
              kind: w.kind,
              ...(w.path ? { path: w.path.slice(0, MAX_FIELD_CHARS) } : {}),
              pages: w.pages,
              ...(w.capped ? { capped: true } : {}),
            })),
          }
        : {}),
      ...(repoDocs && repos
        ? {
            repos: repos.repos.map((r) => ({
              name: r.name.slice(0, MAX_FIELD_CHARS),
              md_files: r.mdFiles,
              ...(r.capped ? { capped: true } : {}),
            })),
            ...(repos.more > 0 ? { more_repos: repos.more } : {}),
          }
        : {}),
      ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
    }),
  };
}

export async function getDoc(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const docs = ctx.docs;
  if (!docs) return { ok: false, content: NO_DOCS };
  let ref = typeof args.ref === "string" ? args.ref : "";
  // A wiki link the user pasted: only this organization's and project's wiki (parsed before any call), resolved to a ref.
  if (!ref && typeof args.url === "string" && args.url.trim() !== "") {
    if (!docs.caps.wiki) return { ok: false, content: WIKI_OFF_NOTE };
    const parsed = parseWikiUrl(args.url, ctx);
    if (!parsed.ok) return { ok: false, content: parsed.error };
    if (!docs.wiki.resolveUrl) return { ok: false, content: INVALID_REF };
    const resolved = await docs.wiki.resolveUrl(parsed.target, ctx, docs.userId);
    if (!resolved.ok) return resolved.result;
    ref = resolved.ref;
  }
  // The prefix decides the source; the ref is parsed strictly before any call is made.
  const kind = ref.startsWith("wiki:") ? "wiki" : ref.startsWith("repo:") ? "repo" : null;
  if (!kind) return { ok: false, content: INVALID_REF };
  if (kind === "wiki" ? !docs.caps.wiki : !docs.caps.repoDocs) {
    return { ok: false, content: kind === "wiki" ? WIKI_OFF_NOTE : REPO_DOCS_OFF_NOTE };
  }
  if ((kind === "wiki" ? parseWikiRef(ref) : parseRepoRef(ref)) === null) return { ok: false, content: INVALID_REF };
  if (docs.budget.remaining <= 0) return { ok: false, content: BUDGET_SPENT };

  const read = await docs[kind].read(ref, ctx, docs.userId);
  if (!read.ok) return read.result;
  // Truncated in the content (not in the JSON) to what remains of the turn's budget.
  const content = read.content.slice(0, Math.max(0, docs.budget.remaining));
  docs.budget.remaining -= content.length;
  return {
    ok: true,
    content: JSON.stringify({
      title: read.title,
      path: read.path,
      content,
      truncated: read.truncated || content.length < read.content.length,
      source_key: sourceKey(read.url),
    }),
    sources: [toSourceRef(kind, read.title, read.url)],
  };
}
