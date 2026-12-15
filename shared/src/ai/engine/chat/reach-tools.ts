import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { PROPOSE_ARTIFACT_LINK_TOOL, proposeArtifactLink } from "./artifact-link-tools";
import { GET_SPRINT_CAPACITY_TOOL, getSprintCapacity } from "./capacity-tools";
import { PROPOSE_COMMENT_TOOL, proposeComment } from "./comment-tools";
import { executePipelineTool, PIPELINE_TOOL_NAMES, PIPELINE_TOOLS } from "./pipeline-tools";
import { executeTestPlanTool, TEST_PLAN_TOOL_NAMES, TEST_PLAN_TOOLS } from "./test-plan-tools";
import type { ToolExecContext, ToolResult } from "./tool-common";

// The chat's reach into the rest of Azure DevOps (comments, artifact links, sprint capacity, test plans, pipelines).
// Read tools: get_sprint_capacity, list_test_plans, get_test_suites, list_test_cases, list_builds, get_build,
// get_build_test_failures, get_build_log. Proposal tools (read and return a UI payload, never write):
// propose_comment, propose_artifact_link, propose_add_test_cases_to_suite, propose_create_test_suite.
// Which are offered per request: tool-selection.ts.

export const REACH_TOOLS: ToolDefinition[] = [
  PROPOSE_COMMENT_TOOL,
  PROPOSE_ARTIFACT_LINK_TOOL,
  GET_SPRINT_CAPACITY_TOOL,
  ...TEST_PLAN_TOOLS,
  ...PIPELINE_TOOLS,
];

export const REACH_TOOL_NAMES: ReadonlySet<string> = new Set(REACH_TOOLS.map((t) => t.name));

/** The proposal tools: UI payloads with their own chunk types, only for clients with "ado-reach". */
export const REACH_PROPOSAL_TOOL_NAMES: ReadonlySet<string> = new Set([
  "propose_comment",
  "propose_artifact_link",
  "propose_add_test_cases_to_suite",
  "propose_create_test_suite",
]);

export function executeReachTool(name: string, args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  if (name === "propose_comment") return proposeComment(args, ctx);
  if (name === "propose_artifact_link") return proposeArtifactLink(args, ctx);
  if (name === "get_sprint_capacity") return getSprintCapacity(args, ctx);
  if (TEST_PLAN_TOOL_NAMES.has(name)) return executeTestPlanTool(name, args, ctx);
  if (PIPELINE_TOOL_NAMES.has(name)) return executePipelineTool(name, args, ctx);
  return Promise.resolve({ ok: false, content: "unknown tool" });
}
