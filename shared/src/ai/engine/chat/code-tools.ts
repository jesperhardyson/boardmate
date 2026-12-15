import type { CodeCard } from "@boardmate/shared";
import type { CodeCtx, CodeSource } from "../code/code-source";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import type { ToolExecContext, ToolResult } from "./tool-common";

// The code tools in the chat: read-only.
// The source makes the calls and checks; here the arguments are parsed, the read budget is shared and each
// response becomes a card (the code-card chunk) plus a model text with the card's marker.

export interface CodeToolsContext {
  source: Pick<CodeSource, "searchCode" | "getFile" | "listPullRequests" | "getPullRequest" | "getDiff" | "allowedRepos" | "resolveRepo">;
  codeCtx: CodeCtx;
  /** The turn's read budget for code (characters), shared by files, diffs and search excerpts. */
  budget: { remaining: number };
  newKey: () => string;
}

export const CODE_TURN_BUDGET_CHARS = 24000;
const MODEL_MAX_CHARS = 6000;

export const PR_TOOL_NAMES: ReadonlySet<string> = new Set(["list_pull_requests", "get_pull_request"]);
export const DIFF_TOOL_NAMES: ReadonlySet<string> = new Set(["get_pull_request_diff"]);
export const FILE_TOOL_NAMES: ReadonlySet<string> = new Set(["search_code", "get_file"]);
export const CODE_TOOL_NAMES: ReadonlySet<string> = new Set([...PR_TOOL_NAMES, ...DIFF_TOOL_NAMES, ...FILE_TOOL_NAMES]);

const NOT_ON = "code is not turned on for the project";
const BUDGET_SPENT = "the code read budget for this answer is used up — answer based on what has already been read";
const SCOPES = ["review", "mine", "active", "work-item"] as const;
const STATUSES = ["active", "completed", "abandoned", "all"] as const;

export const CODE_TOOLS: ToolDefinition[] = [
  {
    name: "list_pull_requests",
    description:
      "Lists pull requests in the project's enabled repos. scope: \"review\" = waiting for review by the user (or the user's " +
      "teams), \"mine\" = created by the user, \"active\" = the project's active ones, \"work-item\" = linked to a work item " +
      "(requires workItemId). Shown as a card.",
    parameters: {
      type: "object",
      properties: {
        scope: { type: "string", enum: [...SCOPES] },
        workItemId: { type: "integer", description: "The work item's id (only for scope \"work-item\")" },
        status: { type: "string", enum: [...STATUSES], description: "Default active (does not apply to review and work-item)" },
        repo: { type: "string", description: "The repo's name, if the question is about a specific repo" },
        top: { type: "integer", description: "Count (default 10, at most 20)" },
      },
      required: ["scope"],
    },
  },
  {
    name: "get_pull_request",
    description:
      "Gets a pull request: status, branches, reviewers and votes, linked work items, comment threads, description and " +
      "changed files. Shown as a card.",
    parameters: { type: "object", properties: { id: { type: "integer", description: "The pull request's id" } }, required: ["id"] },
  },
  {
    name: "get_pull_request_diff",
    description:
      "Reads the changes in ONE file in a pull request (unified diff). Use only when the question requires the actual changes; " +
      "take the path exactly from get_pull_request. Shown as a card.",
    parameters: {
      type: "object",
      properties: { id: { type: "integer", description: "The pull request's id" }, path: { type: "string", description: "The file's path" } },
      required: ["id", "path"],
    },
  },
  {
    name: "search_code",
    description: "Searches the code in the project's enabled repos. Returns files with excerpts around the match. Shown as a card.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "The search term, e.g. a class or function name" },
        repo: { type: "string", description: "The repo's name, if the search is about a specific repo" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_file",
    description:
      "Reads an excerpt of a file on the default branch, with line numbers (at most 200 lines). Take repo and path from an earlier " +
      "response. Shown as a card.",
    parameters: {
      type: "object",
      properties: {
        repo: { type: "string", description: "The repo's name" },
        path: { type: "string", description: "The file's path" },
        startLine: { type: "integer" },
        endLine: { type: "integer" },
      },
      required: ["repo", "path"],
    },
  },
];

/** The card's key: "k" + 6 base36 characters. */
export function newCardKey(): string {
  return `k${(crypto.getRandomValues(new Uint32Array(1))[0]! % 36 ** 6).toString(36).padStart(6, "0")}`;
}

const positiveInt = (x: unknown): number | null => {
  const n = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null;
};
const optInt = (x: unknown): number | undefined => positiveInt(x) ?? undefined;
const text = (x: unknown): string => (typeof x === "string" ? x.trim() : "");

/** The model text: the marker first, then the source's data; long data is truncated. */
function withCard(card: CodeCard, data: string, cap = true): ToolResult {
  const marker = `{"card":"[card:${card.key}]",`;
  const body = data.startsWith("{") && data !== "{}" ? marker + data.slice(1) : `${marker}"data":${JSON.stringify(data)}}`;
  return { ok: true, content: cap && body.length > MODEL_MAX_CHARS ? `${body.slice(0, MODEL_MAX_CHARS)}…(truncated)` : body, codeCard: card };
}

export async function executeCodeTool(name: string, args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const code = ctx.code;
  if (!code) return { ok: false, content: NOT_ON };
  const { source, codeCtx, budget } = code;

  switch (name) {
    case "list_pull_requests": {
      const scope = SCOPES.find((s) => s === args.scope);
      if (!scope) return { ok: false, content: `specify scope: ${SCOPES.join(", ")}` };
      const workItemId = positiveInt(args.workItemId);
      if (scope === "work-item" && workItemId === null) return { ok: false, content: "specify the work item's id (workItemId)" };
      const status = STATUSES.find((s) => s === args.status);
      const repo = text(args.repo);
      const r = await source.listPullRequests(codeCtx, {
        scope,
        ...(workItemId !== null ? { workItemId } : {}),
        ...(status ? { status } : {}),
        ...(repo ? { repo } : {}),
        ...(optInt(args.top) ? { top: optInt(args.top) } : {}),
      });
      if (!r.ok) return r;
      return withCard({ kind: "pr-list", key: code.newKey(), heading: r.heading, prs: r.prs, total: r.total }, r.text);
    }
    case "get_pull_request": {
      const id = positiveInt(args.id);
      if (id === null) return { ok: false, content: "invalid id for the pull request" };
      const r = await source.getPullRequest(codeCtx, id);
      if (!r.ok) return r;
      return withCard({ kind: "pr", key: code.newKey(), pr: r.pr }, r.text);
    }
    case "get_pull_request_diff": {
      const id = positiveInt(args.id);
      const path = text(args.path);
      if (id === null || !path) return { ok: false, content: "specify the pull request's id and the file's path (path)" };
      if (budget.remaining <= 0) return { ok: false, content: BUDGET_SPENT };
      const r = await source.getDiff(codeCtx, id, path, budget);
      if (!r.ok) return r;
      return withCard({ kind: "code-diff", key: code.newKey(), diff: r.diff }, JSON.stringify({ diff: r.text }), false);
    }
    case "search_code": {
      const query = text(args.query);
      if (!query) return { ok: false, content: "specify what to search for (query)" };
      if (budget.remaining <= 0) return { ok: false, content: BUDGET_SPENT };
      const repo = text(args.repo);
      const r = await source.searchCode(codeCtx, query, repo || undefined);
      if (!r.ok) return r;
      // The excerpts count against the budget.
      budget.remaining = Math.max(0, budget.remaining - r.text.length);
      return withCard({ kind: "code-hits", key: code.newKey(), query, total: r.total, hits: r.hits }, r.text);
    }
    case "get_file": {
      const repo = text(args.repo);
      const path = text(args.path);
      if (!repo || !path) return { ok: false, content: "specify repo and the file's path (path)" };
      if (budget.remaining <= 0) return { ok: false, content: BUDGET_SPENT };
      const r = await source.getFile(codeCtx, repo, path, optInt(args.startLine), optInt(args.endLine));
      if (!r.ok) return r;
      const data = r.text.slice(0, budget.remaining);
      budget.remaining = Math.max(0, budget.remaining - data.length);
      return withCard({ kind: "code-file", key: code.newKey(), file: r.excerpt }, data.length < r.text.length ? JSON.stringify({ content: data, truncated: true }) : data, false);
    }
    default:
      return { ok: false, content: "unknown tool" };
  }
}
