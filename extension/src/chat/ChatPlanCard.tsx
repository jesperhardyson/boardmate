import type { CreateProposal, CreateWorkItemResponse, LinkProposal, NodeProposal, PathRef, WorkItemRef } from "@boardmate/shared";
import type { ChatProposal } from "./FieldProposalCard";
import { PlanProposalCard, type PlanProposalCardProps } from "./PlanProposalCard";
import { t } from "../i18n/en-plan";

/** ChatPanel's write paths, as they are; the plan's runner is built here in the lazy chunk. */
export interface ChatPlanCardProps extends Omit<PlanProposalCardProps, "deps"> {
  onCreateWorkItem: (p: CreateProposal) => Promise<CreateWorkItemResponse>;
  onApproveProposal: (p: ChatProposal) => Promise<unknown>;
  onApplyLink?: (p: LinkProposal) => Promise<void>;
  onCreateNode?: (p: NodeProposal, team: string | undefined, beforeSend: () => boolean) => Promise<{ path: string }>;
  /** The chat's links for paths (the sprint board when the team is known). */
  pathUrl?: (ref: PathRef, team: string | undefined) => string | undefined;
  /** A new work item becomes a known ref (chip). */
  onCreatedItem: (ref: WorkItemRef) => void;
  /** A node was created: the next chat call reads the paths again. */
  onNodeCreated: () => void;
}

/** The plan card in the chat: the same write paths as the single cards. */
export function ChatPlanCard(props: ChatPlanCardProps) {
  const { onCreateWorkItem, onApproveProposal, onApplyLink, onCreateNode, pathUrl, onCreatedItem, onNodeCreated, ...card } = props;
  const { team } = card;
  const deps: PlanProposalCardProps["deps"] = {
    createWorkItem: async (p) => {
      const item = await onCreateWorkItem(p);
      onCreatedItem({ id: item.id, title: item.title, type: item.type, state: item.state });
      return item;
    },
    applyField: onApproveProposal,
    // If the write path is missing, the step becomes ✕ with an understandable text.
    applyLink: (p) => (onApplyLink ? onApplyLink(p) : Promise.reject(new Error(t("plan.unsupported")))),
    createNode: async (p, beforeSend) => {
      if (!onCreateNode) throw new Error(t("plan.unsupported"));
      const created = await onCreateNode(p, p.kind === "iteration" && p.addToTeam ? team : undefined, beforeSend);
      onNodeCreated();
      return created;
    },
  };
  // The sprint board only with a known team (otherwise pathUrl's link is a question, not the board).
  const sprintUrl = pathUrl && team ? (path: string) => pathUrl({ kind: "iteration", path }, team) : undefined;
  return <PlanProposalCard {...card} deps={deps} sprintUrl={sprintUrl} />;
}

export default ChatPlanCard;
