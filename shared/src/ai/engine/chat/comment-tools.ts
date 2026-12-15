import { MAX_COMMENT_LENGTH, MAX_COMMENT_MENTIONS, type CommentMention, type CommentProposal } from "@boardmate/shared/src/reach";
import { prepareHtmlFieldText } from "@boardmate/shared/src/html-markdown";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import type { PersonCandidate } from "../workitem/project-people";
import { existingIds, PROPOSAL_SHOWN } from "./move-link-tools";
import { stripFenceMarkers } from "@boardmate/shared/src/ai/fence";
import { findCandidate, findPerson, findSeenPerson, foldName, loadPeople, rankPeople } from "./person-tools";
import { notInProjectResult, parseWorkItemId, type ToolExecContext, type ToolResult } from "./tool-common";

// propose_comment: a new comment on a work item, with @mentions that notify the person. Writes nothing — the hub's
// card posts the comment with the user's token after approval (shared/reach.ts commentHtml).

export const PROPOSE_COMMENT_TOOL: ToolDefinition = {
  name: "propose_comment",
  description:
    "Drafts a comment on a work item; the user approves. text: simple markdown, @Name where someone is mentioned. " +
    "mentions: uniqueNames from find_person.",
  parameters: {
    type: "object",
    properties: {
      id: { type: "integer" },
      text: { type: "string" },
      mentions: { type: "array", items: { type: "string" } },
    },
    required: ["id", "text"],
  },
};

const fail = (content: string): ToolResult => ({ ok: false, content });
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The person to mention: found by find_person this turn, or one of the project's people; never anyone else. */
async function resolveMention(uniqueName: string, ctx: ToolExecContext): Promise<PersonCandidate | ToolResult> {
  const seen = findSeenPerson(ctx, uniqueName);
  if (seen) return seen;
  const people = await loadPeople(ctx);
  if (!Array.isArray(people)) return people;
  return findCandidate(people, uniqueName) ?? fail(`${uniqueName} was not found — use find_person first and give its uniqueName`);
}

/** An @mention-looking token in the model's text: an email, or one to four capitalized words ("@Anna Svensson").
 * Not after a letter, digit or address character (so "anna@contoso.com" in prose is no token). */
const AT_TOKEN = /(?<![\p{L}\p{N}._%+-])@([\w.+-]+@[\w-]+(?:\.[\w-]+)+|\p{Lu}[\p{L}\p{M}'’-]*(?: \p{Lu}[\p{L}\p{M}'’-]*){0,3})/gu;
const nameWords = (s: string) => foldName(s).split(/[\s.@_\\-]+/).filter(Boolean);

/** The people an @token may mean: the folded token equals a display or user name, or all its words are in them. */
function matchesToken(p: PersonCandidate, token: string): boolean {
  const t = foldName(token);
  if (t === foldName(p.displayName) || t === foldName(p.uniqueName)) return true;
  if (t.includes("@")) return false;
  const known = new Set([...nameWords(p.displayName), ...nameWords(p.uniqueName)]);
  return nameWords(token).every((w) => known.has(w));
}

/** Resolves an @token: the longest leading run of its words that matches exactly one person. A shorter run keeps at
 * least two words ("@Anna Smith Can you" → Anna Smith); the first word alone is the caller's last resort (firstWord). */
function resolveToken(token: string, people: readonly PersonCandidate[]): { person: PersonCandidate; used: string } | { ambiguous: PersonCandidate[] } | null {
  const parts = token.includes("@") ? [token] : token.split(" ");
  for (let n = parts.length; n >= Math.min(2, parts.length); n--) {
    const used = parts.slice(0, n).join(" ");
    const hits = [...new Map(people.filter((p) => matchesToken(p, used)).map((p) => [p.uniqueName.toLowerCase(), p])).values()];
    if (hits.length === 1) return { person: hits[0], used };
    if (hits.length > 1) return { ambiguous: hits };
  }
  return null;
}

/** A candidate for the model: the name and user name, untrusted text cleaned to one line. */
const who = (p: PersonCandidate) => `${stripFenceMarkers(p.displayName).replace(/\s+/g, " ").trim().slice(0, 100)} (${p.uniqueName.slice(0, 100)})`;

type Found = { person: PersonCandidate; used: string } | { ambiguous: PersonCandidate[] } | { suggest: PersonCandidate[] };

/** The first word alone ("@Anna Thanks for…" → Anna): only an exact word match with exactly one person. */
function firstWord(token: string): string | null {
  const parts = token.includes("@") ? [] : token.split(" ");
  return parts.length > 1 ? parts[0] : null;
}

/** find_person's lookup for a query (the project's people and the identity search, its caps); the candidates are
 * remembered for this turn. */
async function candidatesFor(query: string, ctx: ToolExecContext): Promise<PersonCandidate[] | ToolResult> {
  if (!ctx.seenPeople) ctx.seenPeople = new Map();
  const result = await findPerson(query, ctx);
  if (!result.ok) return result;
  let names: string[] = [];
  try {
    const list = (JSON.parse(result.content) as { candidates?: { uniqueName?: unknown }[] }).candidates;
    names = (Array.isArray(list) ? list : []).map((c) => (typeof c?.uniqueName === "string" ? c.uniqueName : "")).filter(Boolean);
  } catch {
    names = [];
  }
  return names.map((n) => findSeenPerson(ctx, n)).filter((p): p is PersonCandidate => p !== null);
}

/**
 * An @token none of the known people matches: find_person's lookup. Only a candidate that matches the token (exactly
 * one) becomes the mention — a lone fuzzy hit is only suggested; several matching → ambiguous. For a multi-word token
 * the first word alone is tried last, with the same rule. Never a plain-text mention.
 */
async function lookUp(token: string, ctx: ToolExecContext): Promise<Found | ToolResult> {
  const all = await candidatesFor(token, ctx);
  if (!Array.isArray(all)) return all;
  const matching = all.filter((p) => matchesToken(p, token));
  if (matching.length === 1) return { person: matching[0], used: token };
  if (matching.length > 1) return { ambiguous: matching };
  const word = firstWord(token);
  if (word) {
    const byWord = await candidatesFor(word, ctx);
    if (!Array.isArray(byWord)) return byWord;
    const exact = byWord.filter((p) => matchesToken(p, word));
    if (exact.length === 1) return { person: exact[0], used: word };
    if (exact.length > 1) return { ambiguous: exact };
  }
  return { suggest: all };
}

export async function proposeComment(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const id = parseWorkItemId(args.id);
  if (id === null) return fail("invalid work item id");
  if (typeof args.text !== "string" || args.text.trim() === "") return fail("give the comment's text");
  // HTML from the model becomes the markdown subset; a stray token can never point to a mention.
  let text = prepareHtmlFieldText(args.text.trim(), { mode: "replace" }).text.replace(/@\[/g, "@ [");
  if (text.length > MAX_COMMENT_LENGTH) return fail(`the comment is too long — at most ${MAX_COMMENT_LENGTH} characters`);
  const raw = args.mentions ?? [];
  if (!Array.isArray(raw) || raw.some((m) => typeof m !== "string" || m.trim() === "")) return fail("mentions must be a list of uniqueNames");
  const unique = [...new Set(raw.map((m) => (m as string).trim().toLowerCase()))];
  if (unique.length > MAX_COMMENT_MENTIONS) return fail(`at most ${MAX_COMMENT_MENTIONS} people can be mentioned in one comment`);

  const mentions: CommentMention[] = [];
  const missing: string[] = [];
  for (const name of unique) {
    const person = await resolveMention(name, ctx);
    if (!("uniqueName" in person)) return person;
    if (!person.id) return fail(`${person.displayName} cannot be mentioned (Azure DevOps gave no identity for the person) — write the name without @`);
    const n = mentions.length;
    mentions.push({ id: person.id, displayName: person.displayName });
    // "@Anna Smith" / "@anna@contoso.com" in the text becomes the mention; otherwise it goes first.
    const at = new RegExp(`@(?:${escapeRegExp(person.displayName)}|${escapeRegExp(person.uniqueName)})(?![\\p{L}\\p{N}])`, "giu");
    const replaced = text.replace(at, `@[${n}]`);
    if (replaced === text) missing.push(`@[${n}]`);
    text = replaced;
  }
  if (missing.length > 0) text = `${missing.join(" ")} ${text}`;

  // @Names the model wrote without mentions (regression: "@Anna Svensson" was posted as plain text): resolved against
  // the same people as mentions (find_person this turn, the project's people, the signed-in user), or refused.
  const tokens = [...text.matchAll(AT_TOKEN)].map((m) => m[1]);
  if (tokens.length > 0) {
    const project = await loadPeople(ctx);
    if (!Array.isArray(project)) return project;
    const pool = [...(ctx.seenPeople?.values() ?? []), ...project, ...(ctx.currentUser ? [ctx.currentUser] : [])];
    for (const token of tokens) {
      const word = firstWord(token);
      const byWord = word ? pool.filter((p) => matchesToken(p, word)) : [];
      const found: Found | ToolResult =
        resolveToken(token, pool) ?? (byWord.length === 1 ? { person: byWord[0], used: word! } : await lookUp(token, ctx));
      if ("ok" in found) return found;
      if ("suggest" in found) {
        const closest = found.suggest.length > 0 ? found.suggest : rankPeople(pool, word ?? token.split("@")[0]).candidates;
        return fail(
          `nobody matches "@${token}" exactly${closest.length ? ` — did you mean ${closest.slice(0, 5).map(who).join("; ")}?` : ""} No suggestion ` +
            "was shown. Ask the user who they mean, or write the name without @.",
        );
      }
      if ("ambiguous" in found) {
        return fail(
          `"@${token}" matches several people: ${found.ambiguous.slice(0, 5).map(who).join("; ")} — no suggestion was shown. ` +
            "Ask the user which one they mean, then suggest the comment again with that uniqueName in mentions.",
        );
      }
      const { person, used } = found;
      if (!person.id) return fail(`${person.displayName} cannot be mentioned (Azure DevOps gave no identity for the person) — write the name without @`);
      let n = mentions.findIndex((m) => m.id.toLowerCase() === person.id!.toLowerCase());
      if (n < 0) {
        if (mentions.length >= MAX_COMMENT_MENTIONS) return fail(`at most ${MAX_COMMENT_MENTIONS} people can be mentioned in one comment`);
        n = mentions.push({ id: person.id, displayName: person.displayName }) - 1;
      }
      text = text.replace(`@${used}`, `@[${n}]`);
    }
  }
  if (text.length > MAX_COMMENT_LENGTH) return fail(`the comment is too long — at most ${MAX_COMMENT_LENGTH} characters`);

  const found = await existingIds([id], ctx);
  if (!(found instanceof Set)) return found;
  if (!found.has(id)) return notInProjectResult(id);
  const commentProposal: CommentProposal = { workItemId: id, text, mentions };
  return { ok: true, content: PROPOSAL_SHOWN, commentProposal };
}
