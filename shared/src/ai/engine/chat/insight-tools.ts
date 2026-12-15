import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { ANALYTICS_TOOLS, ANALYTICS_TOOL_NAMES, executeAnalyticsTool } from "./analytics-tools";
import { GET_WORK_ITEM_ATTACHMENT_TOOL, getWorkItemAttachment } from "./attachment-tools";
import { executeGitHistoryTool, GIT_HISTORY_TOOL_NAMES, GIT_HISTORY_TOOLS } from "./git-history-tools";
import type { ToolExecContext, ToolResult } from "./tool-common";
import { PROPOSE_WIKI_PAGE_TOOL, proposeWikiPage } from "./wiki-page-tools";

// The chat's insight and writing tools. Read tools: get_velocity, get_burndown, get_flow_metrics (Analytics),
// get_pull_request_threads, search_commits, get_work_item_attachment. Proposal tool (reads and returns a UI payload,
// never writes): propose_wiki_page. Which are offered per request: tool-selection.ts.

export const INSIGHT_TOOLS: ToolDefinition[] = [...ANALYTICS_TOOLS, PROPOSE_WIKI_PAGE_TOOL, ...GIT_HISTORY_TOOLS, GET_WORK_ITEM_ATTACHMENT_TOOL];

export const INSIGHT_TOOL_NAMES: ReadonlySet<string> = new Set(INSIGHT_TOOLS.map((t) => t.name));

/** The proposal tool: a UI payload with its own chunk type, only for clients with "ado-insight". */
export const INSIGHT_PROPOSAL_TOOL_NAMES: ReadonlySet<string> = new Set(["propose_wiki_page"]);

export { ANALYTICS_TOOL_NAMES, GIT_HISTORY_TOOL_NAMES };

export function executeInsightTool(name: string, args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  if (ANALYTICS_TOOL_NAMES.has(name)) return executeAnalyticsTool(name, args, ctx);
  if (GIT_HISTORY_TOOL_NAMES.has(name)) return executeGitHistoryTool(name, args, ctx);
  if (name === "propose_wiki_page") return proposeWikiPage(args, ctx);
  if (name === "get_work_item_attachment") return getWorkItemAttachment(args, ctx);
  return Promise.resolve({ ok: false, content: "unknown tool" });
}
