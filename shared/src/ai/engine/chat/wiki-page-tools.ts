import { ADO_API_VERSION } from "@boardmate/shared";
import {
  MAX_WIKI_PAGE_CHARS,
  WIKI_PAGE_MODES,
  wikiPathError,
  type WikiPageMode,
  type WikiPageProposal,
} from "@boardmate/shared/src/insight";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { adoReadFetch } from "../ado-fetch";
import { lineDiff } from "../code/line-diff";
import { PROPOSAL_SHOWN } from "./move-link-tools";
import { adoFailure, type ToolExecContext, type ToolResult } from "./tool-common";
import { mentionedIds } from "./grounding";

// propose_wiki_page: a page in one of the project's wikis (project wiki or code wiki) to create, replace or append to.
// Writes nothing: the engine reads the wiki list and the page (content and ETag) with the user's token and returns
// the whole new content with the read's ETag; the card writes it with If-Match after approval, so a page that
// changed in between is never overwritten (412 → "the page changed"), and a create fails when the page exists.
// The model's markdown is cleaned: raw HTML outside code and images are dropped.

export const PROPOSE_WIKI_PAGE_TOOL: ToolDefinition = {
  name: "propose_wiki_page",
  description:
    "Drafts a wiki page (e.g. release notes, a decision log entry); the user approves. mode: create (new page), update " +
    "(content = the whole new page; read it with get_doc first) or append (content is added at the end). content: markdown.",
  parameters: {
    type: "object",
    properties: {
      wiki: { type: "string", description: "The wiki's name; default the project wiki" },
      path: { type: "string", description: "e.g. /Release notes/Sprint 12" },
      content: { type: "string" },
      mode: { type: "string", enum: [...WIKI_PAGE_MODES] },
    },
    required: ["path", "content", "mode"],
  },
};

/** The model's text: at most this many characters (the page itself may be larger after append). */
export const MAX_WIKI_CONTENT = 20_000;
const MAX_DIFF_LINES = 400;
const MAX_DIFF_LINE = 500;
const MAX_LISTED = 15;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Failure = ToolResult & { ok: false };
const fail = (content: string): Failure => ({ ok: false, content });
const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const oneLine = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** Raw HTML (scripts and styles with their content, then every tag) and images out — outside code, which the wiki
 * shows as text. */
function cleanProse(s: string): string {
  return s
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/?[a-zA-Z!][^>]*>/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[image \d+\]/gi, "");
}

/** The model's markdown for the wiki: code blocks and inline code are kept as they are. */
export function cleanWikiMarkdown(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/(^```[\s\S]*?^```[^\n]*$)/m)
    .map((part, i) => (i % 2 === 1 ? part : part.split(/(`[^`\n]+`)/).map((p, j) => (j % 2 === 1 ? p : cleanProse(p))).join("")))
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

interface Wiki {
  id: string;
  name: string;
  /** A code wiki's branch. */
  version?: string;
  project: boolean;
}

const wikiApi = (ctx: ToolExecContext) => `${ctx.adoBaseUrl}/${encodeURIComponent(ctx.projectId)}/_apis/wiki/wikis`;
const get = (url: string, ctx: ToolExecContext) => adoReadFetch(ctx.fetchFn, url, { headers: { Authorization: `Bearer ${ctx.token}` }, signal: ctx.signal });

/** The project's wikis (a wiki reporting another project is dropped), then the one asked for (name or id), or the
 * project wiki. */
async function pickWiki(raw: unknown, ctx: ToolExecContext): Promise<Wiki | Failure> {
  const res = await get(`${wikiApi(ctx)}?api-version=${ADO_API_VERSION}`, ctx);
  if (!res.ok) return adoFailure(res.status, "the project has no wiki") as Failure;
  const body = rec(await res.json().catch(() => null));
  const wikis: Wiki[] = [];
  for (const w of Array.isArray(body.value) ? body.value.map(rec) : []) {
    if (!GUID.test(str(w.id)) || !str(w.name)) continue;
    if (str(w.projectId) && str(w.projectId).toLowerCase() !== ctx.projectId.toLowerCase()) continue;
    const project = str(w.type) !== "codeWiki";
    const version = project ? undefined : str(rec(Array.isArray(w.versions) ? w.versions[0] : null).version);
    if (!project && !/^[\w./-]{1,250}$/.test(version ?? "")) continue;
    wikis.push({ id: str(w.id), name: oneLine(str(w.name), 200), project, ...(version ? { version } : {}) });
  }
  if (wikis.length === 0) return fail("the project has no wiki — create it in Azure DevOps first");
  const wanted = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  const hit = wanted
    ? wikis.find((w) => w.id.toLowerCase() === wanted || w.name.toLowerCase() === wanted)
    : (wikis.find((w) => w.project) ?? (wikis.length === 1 ? wikis[0] : undefined));
  if (hit) return hit;
  return fail(`${wanted ? "no such wiki in the project" : "say which wiki"} — the project's wikis: ${wikis.slice(0, MAX_LISTED).map((w) => w.name).join(", ")}`);
}

const versionQuery = (w: Wiki) => (w.version ? `&versionDescriptor.version=${encodeURIComponent(w.version)}&versionDescriptor.versionType=branch` : "");

/** The page's content and ETag, null when it doesn't exist. */
async function readPage(wiki: Wiki, path: string, ctx: ToolExecContext): Promise<{ content: string; etag: string | null } | null | Failure> {
  const url = `${wikiApi(ctx)}/${encodeURIComponent(wiki.id)}/pages?path=${encodeURIComponent(path)}&includeContent=true${versionQuery(wiki)}&api-version=${ADO_API_VERSION}`;
  const res = await get(url, ctx);
  if (res.status === 404) return null;
  if (!res.ok) return adoFailure(res.status, "the wiki page could not be read") as Failure;
  const etag = (res.headers as Headers | undefined)?.get?.("ETag") ?? null;
  const content = str(rec(await res.json().catch(() => null)).content).replace(/\r\n?/g, "\n");
  return { content, etag: etag && /^[\x21-\x7e]{1,256}$/.test(etag) ? etag : null };
}

/** At most this many pages are read from the tree. */
const MAX_TREE_PAGES = 5000;

/** The wiki's page paths (the tree, without content); a wiki without pages gives []. */
async function pagePaths(wiki: Wiki, ctx: ToolExecContext): Promise<string[] | Failure> {
  const res = await get(`${wikiApi(ctx)}/${encodeURIComponent(wiki.id)}/pages?recursionLevel=full${versionQuery(wiki)}&api-version=${ADO_API_VERSION}`, ctx);
  if (res.status === 404) return [];
  if (!res.ok) return adoFailure(res.status, "the wiki's pages could not be read") as Failure;
  const paths: string[] = [];
  const stack: unknown[] = [await res.json().catch(() => null)];
  while (stack.length > 0 && paths.length < MAX_TREE_PAGES) {
    const node = rec(stack.shift());
    if (str(node.path).startsWith("/") && node.path !== "/") paths.push(str(node.path));
    if (Array.isArray(node.subPages)) stack.push(...node.subPages);
  }
  return paths;
}

/** Spaces and hyphens are the same in a page name ("Release notes" = "Release-notes"), and case doesn't matter; nothing
 * else is folded (no underscores, nothing dropped, so "Sprint 12" never matches "Sprint 1-2"). */
const nameKey = (s: string) => s.toLowerCase().replace(/[\s-]+/g, " ").trim();

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** At most this many pages (the tree's cap), and this much of each name, are compared for the "closest pages" hint. */
const MAX_COMPARED = 5000;
const MAX_COMPARED_NAME = 80;

/**
 * The model's path against the wiki's real pages: every parent must be an existing page (its exact spelling is used);
 * the leaf is an existing page (`exists`) or a new name in its siblings' style (hyphens when the siblings use them).
 * Exact names first, then case-insensitive, then spaces = hyphens; two such candidates are `ambiguous`. A parent that
 * doesn't exist gives `missing` with the closest existing pages.
 */
export function resolveWikiPath(
  path: string,
  pages: readonly string[],
): { path: string; exists: boolean } | { missing: string; closest: string[] } | { ambiguous: string[] } {
  const kids = (parent: string) => pages.filter((p) => p.startsWith(`${parent}/`) && p.lastIndexOf("/") === parent.length).map((p) => p.slice(parent.length + 1));
  const find = (names: string[], seg: string): string | string[] | undefined => {
    if (names.includes(seg)) return seg;
    const ci = names.filter((n) => n.toLowerCase() === seg.toLowerCase());
    const fuzzy = ci.length > 0 ? ci : names.filter((n) => nameKey(n) === nameKey(seg));
    return fuzzy.length <= 1 ? fuzzy[0] : fuzzy;
  };
  const segs = path.split("/").filter(Boolean);
  let parent = "";
  for (const seg of segs.slice(0, -1)) {
    const names = kids(parent);
    const hit = find(names, seg);
    if (Array.isArray(hit)) return { ambiguous: hit.map((n) => `${parent}/${n}`) };
    if (hit === undefined) {
      // The closest names among the siblings (or every page when there are none), each distance computed once.
      const pool = (names.length > 0 ? names.map((n) => `${parent}/${n}`) : pages).slice(0, MAX_COMPARED);
      const key = nameKey(seg).slice(0, MAX_COMPARED_NAME);
      const closest = pool
        .map((p) => ({ p, d: distance(nameKey(p.slice(p.lastIndexOf("/") + 1)).slice(0, MAX_COMPARED_NAME), key) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 5)
        .map((x) => x.p);
      return { missing: `${parent}/${seg}`, closest };
    }
    parent = `${parent}/${hit}`;
  }
  const leaf = segs[segs.length - 1];
  const siblings = kids(parent);
  const same = find(siblings, leaf);
  if (Array.isArray(same)) return { ambiguous: same.map((n) => `${parent}/${n}`) };
  if (same !== undefined) return { path: `${parent}/${same}`, exists: true };
  const hyphens = siblings.some((n) => n.includes("-")) && !siblings.some((n) => n.includes(" "));
  return { path: `${parent}/${hyphens ? leaf.replace(/ /g, "-") : leaf}`, exists: false };
}

const cap = (l: string) => (l.length > MAX_DIFF_LINE ? `${l.slice(0, MAX_DIFF_LINE - 1)}…` : l);

/** The card's lines: "+" added, "-" removed, " " unchanged, "~" lines left out. */
function diffLines(mode: WikiPageMode, before: string, after: string): string[] {
  const a = before === "" ? [] : before.split("\n");
  const b = after.split("\n");
  let out: string[];
  if (mode === "create" || before.trim() === "") out = b.map((l) => `+${l}`);
  else if (mode === "append") {
    const kept = before.replace(/\s+$/, "").split("\n");
    out = [...(kept.length > 1 ? ["~"] : []), ` ${kept[kept.length - 1]}`, ...b.slice(kept.length).map((l) => `+${l}`)];
  } else {
    const { hunks } = lineDiff(a, b, 2);
    out = [];
    hunks.forEach((h, i) => {
      const first = h.lines[0];
      if (i > 0 || (first && (first.old ?? 1) > 1 && (first.new ?? 1) > 1)) out.push("~");
      for (const l of h.lines) out.push(`${l.kind === "ctx" ? " " : l.kind === "add" ? "+" : "-"}${l.text}`);
    });
    const last = hunks.at(-1)?.lines.at(-1);
    if (last && (last.old ?? 0) < a.length && (last.new ?? 0) < b.length) out.push("~");
  }
  return out.length > MAX_DIFF_LINES ? [...out.slice(0, MAX_DIFF_LINES - 1).map(cap), "~"] : out.map(cap);
}

export async function proposeWikiPage(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const mode = args.mode as WikiPageMode;
  if (!WIKI_PAGE_MODES.includes(mode)) return fail("mode must be create, update or append");
  const pathError = wikiPathError(args.path);
  if (pathError) return fail(pathError);
  if (typeof args.content !== "string" || args.content.trim() === "") return fail("give the page's content");
  if (args.content.length > MAX_WIKI_CONTENT) return fail(`the content is too long — at most ${MAX_WIKI_CONTENT} characters`);
  const text = cleanWikiMarkdown(args.content);
  if (text === "") return fail("the content is empty after removing HTML and images");

  // The grounding check: a work item id in the page must come from a tool in this turn (or the user), never from memory.
  const ungrounded = ctx.isGrounded ? mentionedIds(text).filter((id) => !ctx.isGrounded!(id)) : [];
  if (ungrounded.length > 0) {
    return fail(
      `the page mentions ids no tool returned in this turn (${ungrounded.slice(0, 10).map((id) => `#${id}`).join(", ")}) — read them first ` +
        "(get_work_item, search_work_items, get_iteration_summary) or leave them out; write only what the tools returned",
    );
  }

  const wiki = await pickWiki(args.wiki, ctx);
  if ("ok" in wiki) return wiki;
  let path = args.path as string;
  let page = await readPage(wiki, path, ctx);
  if (page !== null && "ok" in page) return page;
  if (!page) {
    // Not at that exact path: resolve it against the wiki's pages (the parents must exist; case, spaces and hyphens
    // don't matter), so the card never shows a page that can't be written.
    const pages = await pagePaths(wiki, ctx);
    if ("ok" in pages) return pages;
    const resolved = resolveWikiPath(path, pages);
    if ("ambiguous" in resolved) {
      return fail(`more than one page matches that path: ${resolved.ambiguous.slice(0, 5).join(", ")} — use the exact path`);
    }
    if ("missing" in resolved) {
      const { closest } = resolved;
      return fail(
        `the parent page ${resolved.missing} doesn't exist in the wiki — put the page under an existing page` +
          (closest.length > 0 ? `; the closest existing pages: ${closest.join(", ")}` : "; the wiki has no pages yet, so use a top-level path"),
      );
    }
    path = resolved.path;
    if (resolved.exists && mode === "create") return fail(`a page already exists at ${path} — use update or append`);
    if (resolved.exists) {
      page = await readPage(wiki, path, ctx);
      if (page !== null && "ok" in page) return page;
    }
  }
  if (mode === "create" && page) return fail(`a page already exists at ${path} — use update or append`);
  if (mode !== "create" && !page) return fail(`there is no page at ${path} — use mode create`);
  if (page && !page.etag) return fail("the page's version could not be read — nothing can be suggested safely; try again");

  const before = page?.content ?? "";
  const content = mode === "append" && before.trim() !== "" ? `${before.replace(/\s+$/, "")}\n\n${text}` : text;
  if (content.length > MAX_WIKI_PAGE_CHARS) return fail(`the page would be too large to write from the chat (over ${MAX_WIKI_PAGE_CHARS} characters)`);
  if (mode === "update" && content === before.trim()) return fail("the page already has exactly this content — nothing to change");

  const wikiPageProposal: WikiPageProposal = {
    wikiId: wiki.id,
    wikiName: wiki.name,
    path,
    mode,
    content,
    ...(page?.etag ? { etag: page.etag } : {}),
    ...(wiki.version ? { version: wiki.version } : {}),
    diff: diffLines(mode, before, content),
  };
  return { ok: true, content: PROPOSAL_SHOWN, wikiPageProposal };
}
