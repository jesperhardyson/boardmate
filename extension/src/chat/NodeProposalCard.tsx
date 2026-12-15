import { useState } from "preact/hooks";
import type { ReactNode } from "react";
import type { NodeProposal } from "@boardmate/shared";
import { checkNodeProposal } from "@boardmate/shared/src/node-proposals";
import { fill, t } from "../i18n/en-node";
import { AiLabel, ProposalMessage, Rejected, useInvalid } from "./FieldProposalCard";
import type { CreatedNode } from "../api/node-writer";
import { useLocked } from "./card-frame";

/** idle → creating → created; error → idle (new attempt); network error after
 * POST → uncertain (locked, may have been created); Discard → rejected. */
export type NodeProposalStatus = "idle" | "creating" | "created" | "rejected" | "uncertain";

export interface NodeProposalCardProps {
  proposal: NodeProposal;
  status: NodeProposalStatus;
  /** Error from the latest attempt (or "may have been created"). */
  error: string | null;
  /** The outcome when the node was created. */
  created?: CreatedNode;
  /** True while Discard still comes before the write. */
  rejectable: boolean;
  /** The project's default team. If missing, no team checkbox is shown. */
  team?: string;
  /** The parent's path as a link if it's known, otherwise text. */
  renderPath: (kind: "iteration" | "area", path: string) => ReactNode;
  /** The (edited, checked) suggestion to create. `proposal` comes
   * unchecked from the stream; an invalid suggestion isn't shown. */
  onApprove: (p: NodeProposal) => void;
  onReject: () => void;
  /** The card rejected the suggestion and shows nothing (ChatPanel then doesn't wait for it). */
  onInvalid?: () => void;
}

/**
 * Approval card for a new iteration or a new area. Name and dates
 * can be edited and are checked with checkNodeProposal on every change.
 * The model's text is only shown as text and in fields — never as HTML. The write
 * and the locking are handled by ChatPanel.
 */
export function NodeProposalCard({
  proposal,
  status,
  error,
  created,
  rejectable,
  team,
  renderPath,
  onApprove,
  onReject,
  onInvalid,
}: NodeProposalCardProps) {
  const [name, setName] = useState(proposal.name);
  const [startDate, setStartDate] = useState(proposal.startDate ?? "");
  const [finishDate, setFinishDate] = useState(proposal.finishDate ?? "");
  const [addToTeam, setAddToTeam] = useState(proposal.addToTeam === true);
  const iteration = proposal.kind === "iteration";
  const showTeam = iteration && team !== undefined && team !== "";
  const valid = checkNodeProposal(proposal).ok;
  const frozen = useLocked();
  useInvalid(!valid, onInvalid);

  if (status === "rejected") return <Rejected />;
  // The suggestion from the stream is checked here (not in ChatPanel): invalid → no card.
  if (!valid) return null;

  const check = checkNodeProposal({
    kind: proposal.kind,
    parentPath: proposal.parentPath,
    name,
    ...(iteration ? { startDate, finishDate, addToTeam: showTeam && addToTeam } : {}),
  });
  const parent = renderPath(proposal.kind, proposal.parentPath);
  const leaf = name.trim();

  if (status === "created" && created) {
    return (
      <ProposalMessage>
        <div className="proposal create-proposal is-done" data-phase={status}>
          <p className="proposal-done">
            <span>{t("chat.nodeCreated")}</span> {renderPath(proposal.kind, created.path)}
          </p>
          {created.teamError && <p className="chat-error">{created.teamError}</p>}
        </div>
      </ProposalMessage>
    );
  }

  const locked = status !== "idle";
  const message = error ?? (check.ok ? null : check.message);
  return (
    <ProposalMessage>
      <div className="proposal create-proposal" data-phase={status}>
        <h3 className="proposal-title">
          <AiLabel /> <span>{t(iteration ? "chat.nodeTitleIteration" : "chat.nodeTitleArea")}</span>
        </h3>
        <p className="node-path" data-testid="node-path">
          <span className="proposal-tone">{t("chat.nodePathLabel")}</span> {parent}
          {`\\${leaf}`}
        </p>
        <label className="create-field">
          <span>{t("chat.nodeNameLabel")}</span>
          <input value={name} disabled={locked} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        {iteration && (
          <div className="node-dates">
            <label className="create-field">
              <span>{t("chat.nodeStartLabel")}</span>
              <input type="date" value={startDate} disabled={locked} onInput={(e) => setStartDate(e.currentTarget.value)} />
            </label>
            <label className="create-field">
              <span>{t("chat.nodeFinishLabel")}</span>
              <input type="date" value={finishDate} disabled={locked} onInput={(e) => setFinishDate(e.currentTarget.value)} />
            </label>
          </div>
        )}
        {showTeam && (
          <label className="node-check">
            <input type="checkbox" checked={addToTeam} disabled={locked} onChange={(e) => setAddToTeam(e.currentTarget.checked)} />
            <span>{fill(t("chat.nodeAddToTeam"), { team })}</span>
          </label>
        )}
        {message && (
          <p className="chat-error" role="alert">
            {message}
          </p>
        )}
        {status !== "uncertain" && !frozen && (
          <div className="btn-row">
            {status === "creating" && (
              <span className="chat-status" role="status">
                <span className="dt-spinner" />
                {t("chat.creating")}
              </span>
            )}
            <button type="button" className="btn-ghost" disabled={!rejectable} onClick={onReject}>
              {t("chat.reject")}
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={locked || !check.ok}
              onClick={() => check.ok && onApprove(check.proposal)}
            >
              {t("preview.approve")}
            </button>
          </div>
        )}
      </div>
    </ProposalMessage>
  );
}
