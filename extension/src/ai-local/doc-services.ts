import { CodeSource } from "@boardmate/shared/src/ai/engine/code/code-source";
import { RepoDocsSource } from "@boardmate/shared/src/ai/engine/docs/repo-source";
import { DocSourcesStatusService } from "@boardmate/shared/src/ai/engine/docs/sources-status";
import { WikiSource } from "@boardmate/shared/src/ai/engine/docs/wiki-source";

// The documentation and code sources, once per page in the browser. A module apart from
// services.ts, so the features that never search documents or code don't carry these. Every cache inside is keyed
// by organization, user and project (scopeKey); they hold lists and trees, never a page's or a file's content.

export interface LocalDocServices {
  wiki: WikiSource;
  /** Markdown files in the project's repos. */
  repo: RepoDocsSource;
  /** Code, pull requests and builds (the fetch comes with each call's context). */
  code: CodeSource;
  /** The settings' status of the wiki and repo sources. */
  status: DocSourcesStatusService;
}

const byFetch = new WeakMap<typeof fetch, LocalDocServices>();

export function localDocServices(fetchFn: typeof fetch): LocalDocServices {
  let s = byFetch.get(fetchFn);
  if (!s) {
    s = {
      wiki: new WikiSource({ fetchFn }),
      repo: new RepoDocsSource({ fetchFn }),
      code: new CodeSource({}),
      status: new DocSourcesStatusService({ fetchFn }),
    };
    byFetch.set(fetchFn, s);
  }
  return s;
}
