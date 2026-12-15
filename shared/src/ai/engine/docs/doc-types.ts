import type { ToolResult } from "../chat/tool-common";

// Shared types for the documentation sources (wiki, repo .md). No source
// stores content; only path lists may be cached (see user-cache.ts).

export interface DocHit {
  /** Opaque key that `read` accepts (wikiRef etc.). */
  ref: string;
  source: "wiki" | "repo";
  title: string;
  path: string;
  /** Plain text, at most DOC_SNIPPET_CAP characters. */
  snippet: string;
  url: string;
  /** Code wikis only: the repo and file path, so duplicates of repo-source hits can be removed. */
  repoId?: string;
  repoPath?: string;
}

export type DocSearchOutcome =
  | {
      ok: true;
      hits: DocHit[];
      mode: "search" | "basic";
      /** basic because Search failed right now (network error/5xx), not because it is missing. */
      transient?: true;
      /** basic because Search returned no hits (e.g. a lagging index), not because it is missing. */
      emptySearch?: true;
      /** Short notes for the model, e.g. repos that were skipped. */
      notes?: string[];
    }
  | { ok: false; result: ToolResult };

export interface DocRead {
  ok: true;
  title: string;
  path: string;
  url: string;
  content: string;
  truncated: boolean;
}

export const DOC_CONTENT_CAP = 12000;
export const DOC_SNIPPET_CAP = 300;
