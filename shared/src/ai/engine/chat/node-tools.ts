import { checkNodeProposal, nodePath } from "@boardmate/shared/src/node-proposals";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import { loadPaths, PROPOSAL_SHOWN, suggestPaths } from "./move-link-tools";
import type { ToolExecContext, ToolResult } from "./tool-common";

// propose_create_node: suggestion for a new iteration (sprint) or a new
// area. Only reads with the user's token — nothing is written. The suggestion goes
// as UI payload (node-proposal chunk) to the client, which creates the node with
// the user's token only after a click on Approve.

export const PROPOSE_CREATE_NODE_TOOL: ToolDefinition = {
  name: "propose_create_node",
  description:
    "Drafts a NEW iteration (sprint) or area. Creates NOTHING: the user can edit and must approve the card. parentPath: " +
    "an existing path (list_iterations / list_areas — never make one up) or the project's name (the root). Iterations " +
    "only: startDate and finishDate (YYYY-MM-DD, both or neither) and addToTeam=true to add it to the team's sprints.",
  parameters: {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["iteration", "area"] },
      parentPath: { type: "string", description: "e.g. Project\\Release 2" },
      name: { type: "string", description: "e.g. Sprint 7" },
      startDate: { type: "string" },
      finishDate: { type: "string" },
      addToTeam: { type: "boolean" },
    },
    required: ["kind", "parentPath", "name"],
  },
};

const LIST_TOOL = { iteration: "list_iterations", area: "list_areas" } as const;
const KIND_LABEL = { iteration: "iteration", area: "area" } as const;
const GROUP_SEGMENT = { iteration: "iteration", area: "area" } as const;

/** The path as segments: leading/trailing and double `\` removed, segments trimmed. */
const segments = (raw: string): string[] =>
  raw
    .split(/\\+/)
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * The parent must be among the project's paths (the root, the project's name,
 * is the first) — case-insensitive, in ADO's casing, and also in
 * classificationnodes form (`\Project\Iteration\…`). The name must be unique
 * among the parent's children (case-insensitive).
 */
export async function proposeCreateNode(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolResult> {
  const check = checkNodeProposal(args);
  if (!check.ok) return { ok: false, content: check.message };
  const proposal = check.proposal;
  const { kind } = proposal;

  const paths = await loadPaths(kind, ctx);
  if (!Array.isArray(paths)) return paths;
  const byLower = new Map(paths.map((p) => [p.toLowerCase(), p]));
  const parts = segments(proposal.parentPath);
  const withoutGroup = parts.length >= 2 && parts[1].toLowerCase() === GROUP_SEGMENT[kind] ? [parts[0], ...parts.slice(2)] : null;
  const parent = byLower.get(parts.join("\\").toLowerCase()) ?? (withoutGroup ? byLower.get(withoutGroup.join("\\").toLowerCase()) : undefined);
  if (!parent) {
    return {
      ok: false,
      content:
        `the parent ${KIND_LABEL[kind]} "${parts.join("\\")}" does not exist in the project. Nearest: ` +
        `${JSON.stringify(suggestPaths(paths, proposal.parentPath))} — use ${LIST_TOOL[kind]} for valid paths ` +
        "and never make up a path",
    };
  }
  const existing = byLower.get(nodePath({ parentPath: parent, name: proposal.name }).toLowerCase());
  if (existing) {
    return { ok: false, content: `there is already ${kind === "iteration" ? "an iteration" : "an area"} ${existing} — choose another name` };
  }
  return {
    ok: true,
    content: PROPOSAL_SHOWN,
    nodeProposal: { ...proposal, parentPath: parent },
    paths: [{ kind, path: parent }],
  };
}
