import { useRef, useState } from "preact/hooks";
import type { ReactNode } from "react";
import { checkLinkProposal, checkMoveProposal, type LinkProposal, type MoveProposal } from "@boardmate/shared";
import { fieldTitle, t } from "../i18n/en-chat-lazy";
import { ChangeTable, changeSummary, pathText, type ChangeRow } from "./ChangeTable";
import { Actions, AiLabel, ProposalMessage, Rejected, useInvalid, type RenderPath } from "./FieldProposalCard";

// The move and link cards. The writes are done by ChatPanel (onMove/onApply);
// the cards hold the lock against double clicks, the checkboxes and the outcome per row.
// Titles and paths are only shown as text or known links.

type RenderRef = (id: number, key: string) => ReactNode;
type Phase = "idle" | "running" | "done" | "rejected";

const errorText = (e: unknown): string => (e instanceof Error ? e.message : t("error.generic"));

export interface MoveProposalCardProps {
  proposal: MoveProposal;
  renderRef: RenderRef;
  renderPath: RenderPath;
  /** Moves ONE work item (writes the field). Throws on error. */
  onMove: (id: number) => Promise<void>;
  /** True while the writes are in progress (the card can't be released then). */
  onRunning: (running: boolean) => void;
  /** After the run: number moved and failed. */
  onDone: (moved: number, failed: number, movedIds: number[]) => void;
  /** The user discarded the card (usage); the number of work items. */
  onReject?: (items: number) => void;
}

/**
 * Move several work items to the same iteration/area. One preselected checkbox per
 * work item; Apply writes ONLY the checked ones, one at a time, with an outcome per row.
 * Locked while running; one run per card.
 */
export function MoveProposalCard({ proposal, renderRef, renderPath, onMove, onRunning, onDone, onReject }: MoveProposalCardProps) {
  const { field, value, items } = proposal;
  const kind = field === "System.IterationPath" ? "iteration" : "area";
  const [checked, setChecked] = useState(() => new Set(items.map((i) => i.id)));
  // id → true (moved) or the error message.
  const [results, setResults] = useState<Record<number, true | string>>({});
  const [phase, setPhase] = useState<Phase>("idle");
  // The lock is set synchronously — two quick clicks don't get to see new state.
  const lock = useRef(false);
  if (phase === "rejected") return <Rejected />;
  const idle = phase === "idle";

  async function approve(): Promise<void> {
    const ids = items.filter((i) => checked.has(i.id)).map((i) => i.id);
    if (lock.current || ids.length === 0) return;
    lock.current = true;
    setPhase("running");
    onRunning(true);
    let moved = 0;
    const done: number[] = [];
    for (const id of ids) {
      let result: true | string = true;
      try {
        await onMove(id);
        moved++;
        done.push(id);
      } catch (e) {
        result = errorText(e);
      }
      setResults((prev) => ({ ...prev, [id]: result }));
    }
    setPhase("done");
    onRunning(false);
    onDone(moved, ids.length - moved, done);
  }


  const name = fieldTitle(field);
  const rows: ChangeRow[] = items.map((it) => {
    const r = results[it.id];
    return {
      key: String(it.id),
      item: renderRef(it.id, "r"),
      label: `#${it.id} ${it.title}`,
      field: name,
      old: it.current && pathText(field, it.current),
      new: pathText(field, value),
      on: checked.has(it.id),
      locked: !idle,
      ...(r === true ? { res: "✓" } : r ? { bad: r } : {}),
    };
  });

  return (
    <ProposalMessage>
      <div className="proposal" data-status={phase}>
        <div className="proposal-head">
          <h3 className="proposal-title">
            <AiLabel /> <span>{name}</span> <span aria-hidden="true">→</span> {renderPath(kind, value)}
          </h3>
        </div>
        <ChangeTable rows={rows} fields pick={(keys, on) => setChecked((prev) => {
          const next = new Set(prev);
          for (const k of keys) if (on) next.add(Number(k)); else next.delete(Number(k));
          return next;
        })} />
        {phase === "done" ? (
          <p className="proposal-tone" role="status">
            {changeSummary(rows)}
          </p>
        ) : (
          <Actions busy={!idle} blocked={checked.size === 0} onApprove={() => void approve()} onReject={() => {
            setPhase("rejected");
            onReject?.(items.length);
          }} />
        )}
      </div>
    </ProposalMessage>
  );
}

export interface LinkProposalCardProps {
  proposal: LinkProposal;
  renderRef: RenderRef;
  /** Writes the link. Throws on error (the card can be retried). */
  onApply: () => Promise<void>;
  onRunning: (running: boolean) => void;
  onDone: () => void;
  /** The user discarded the card (usage). */
  onReject?: () => void;
}

/**
 * Link/unlink two work items. The heading always says who becomes the child
 * ("Link #7 → child of #2"), regardless of which side the relation is added on.
 */
export function LinkProposalCard({ proposal, renderRef, onApply, onRunning, onDone, onReject }: LinkProposalCardProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  if (phase === "rejected") return <Rejected />;
  const { sourceId, targetId, type, action } = proposal;
  // child: the target becomes the source's child; parent: the source becomes the target's child.
  const [a, b] = type === "child" ? [targetId, sourceId] : [sourceId, targetId];
  const what = (
    <>
      <span>{t(action === "add" ? "chat.linkAdd" : "chat.linkRemove")}</span> {renderRef(a, "a")}{" "}
      <span aria-hidden="true">→</span> <span>{t(type === "related" ? "chat.linkRelated" : "chat.linkChild")}</span>{" "}
      {renderRef(b, "b")}
    </>
  );

  function approve(): void {
    if (lock.current) return;
    lock.current = true;
    setPhase("running");
    setError(null);
    onRunning(true);
    onApply().then(
      () => {
        setPhase("done");
        onRunning(false);
        onDone();
      },
      (e: unknown) => {
        lock.current = false; // error → can be retried
        setError(errorText(e));
        setPhase("idle");
        onRunning(false);
      },
    );
  }

  if (phase === "done") {
    return (
      <ProposalMessage>
        <div className="proposal is-done">
          <p className="proposal-done">
            <AiLabel /> ✓ {what}
          </p>
        </div>
      </ProposalMessage>
    );
  }
  return (
    <ProposalMessage>
      <div className="proposal" data-status={phase}>
        <div className="proposal-head">
          <h3 className="proposal-title">
            <AiLabel /> {what}
          </h3>
        </div>
        {error && (
          <p className="chat-error" role="alert">
            {error}
          </p>
        )}
        <Actions
          busy={phase === "running"}
          onApprove={approve}
          onReject={() => {
            setPhase("rejected");
            onReject?.();
          }}
        />
      </div>
    </ProposalMessage>
  );
}

/** The move card with the check in the lazy chunk: an invalid suggestion from the stream isn't shown. */
export function CheckedMoveCard({
  raw,
  onMove,
  onDone,
  onInvalid,
  ...rest
}: Omit<MoveProposalCardProps, "proposal" | "onMove" | "onDone"> & {
  raw: unknown;
  onMove: (p: MoveProposal, id: number) => Promise<void>;
  onDone: (p: MoveProposal, moved: number, failed: number, movedIds: number[]) => void;
  onInvalid?: () => void;
}) {
  const [p] = useState(() => checkMoveProposal(raw));
  useInvalid(!p, onInvalid);
  if (!p) return null;
  return <MoveProposalCard {...rest} proposal={p} onMove={(id) => onMove(p, id)} onDone={(m, f, ids) => onDone(p, m, f, ids)} />;
}

/** The link card with the check in the lazy chunk. */
export function CheckedLinkCard({
  raw,
  onApply,
  onDone,
  onInvalid,
  ...rest
}: Omit<LinkProposalCardProps, "proposal" | "onApply" | "onDone"> & {
  raw: unknown;
  onApply: (p: LinkProposal) => Promise<void>;
  onDone: (p: LinkProposal) => void;
  onInvalid?: () => void;
}) {
  const [p] = useState(() => checkLinkProposal(raw));
  useInvalid(!p, onInvalid);
  if (!p) return null;
  return <LinkProposalCard {...rest} proposal={p} onApply={() => onApply(p)} onDone={() => onDone(p)} />;
}
