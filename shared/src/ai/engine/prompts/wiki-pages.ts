import { sourceKey, type DocCapabilities, type SourceRef } from "@boardmate/shared";
import type { DocRead } from "../docs/doc-types";
import { settleWithin } from "../settle-within";

// the template's pinned wiki pages are read with the wiki source —
// the user's token, project-scoped, no caching of the content.

/** Cap for all pages together. */
export const MAX_WIKI_CHARS = 6000;
/** A page (and the read of Boardmate's sources) that has not answered within this time counts as unread. */
export const WIKI_READ_TIMEOUT_MS = 5000;

export interface WikiPagesDeps {
  /** The project's "Boardmate's sources"; wiki turned off = no pages are read. */
  capabilities: () => Promise<DocCapabilities>;
  /** One page; a failed response or an error counts as unread. */
  read: (ref: string) => Promise<DocRead | { ok: false }>;
}

export interface TemplateWikiPages {
  /** The pages' text, labeled with the title, capped at MAX_WIKI_CHARS. Untrusted data. */
  text: string;
  /** The pages that were read ("Based on" in the panel). */
  sources: SourceRef[];
  /** Pages that could not be read (missing, no permission, wiki turned off). */
  unread: number;
}

export async function readTemplateWikiPages(
  refs: readonly string[],
  deps: WikiPagesDeps,
  timeoutMs = WIKI_READ_TIMEOUT_MS,
): Promise<TemplateWikiPages> {
  const caps = await settleWithin(deps.capabilities(), timeoutMs);
  if (!caps?.wiki) return { text: "", sources: [], unread: refs.length };
  const reads = await Promise.all(refs.map((ref) => settleWithin(deps.read(ref), timeoutMs)));
  const pages = reads.filter((r): r is DocRead => r?.ok === true);
  // The pages in order until the cap is reached; only pages whose text was included are listed in "Based on".
  let text = "";
  const sources: SourceRef[] = [];
  for (const p of pages) {
    const room = MAX_WIKI_CHARS - text.length - (text ? 2 : 0);
    const block = `[${p.title}]\n${p.content.trim()}`;
    if (room <= p.title.length + 3) break;
    text += (text ? "\n\n" : "") + block.slice(0, room);
    sources.push({ key: sourceKey(p.url), kind: "wiki", title: p.title, url: p.url });
  }
  return { text, sources, unread: refs.length - pages.length };
}
