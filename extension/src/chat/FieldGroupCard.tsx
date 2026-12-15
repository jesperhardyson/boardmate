import { useEffect, useRef, useState } from "preact/hooks";
import type { ReactNode } from "react";
import { proposalFieldKind } from "@boardmate/shared";
import { fill, t } from "../i18n/en-cards";
import { Framed, type CardFrame } from "./card-frame";
import { ChangeTable, changeSummary, pathText, type ChangeRow } from "./ChangeTable";
import {
  Actions,
  AiLabel,
  approvable,
  CheckedFieldCard,
  fieldTitle,
  fieldTrace,
  ProposalMessage,
  Rejected,
  type ChatProposal,
  type FieldProposalStatus,
  type ReadCurrent,
  type RenderPath,
} from "./FieldProposalCard";

// Several field changes in one answer (e.g. Assigned To on #51 and on #57) as ONE card with the K6 change table,
// instead of one card per change. Only short, scalar fields are grouped: the field kinds person, state, priority,
// path, tags and text (the title) — their values fit in a table cell as old → new. Rich text fields (kind html:
// description, acceptance criteria, repro steps …) keep their own card: their values are long, and that card's
// Current | Suggested view and the formatting warning on replace matter. One groupable change keeps its own card.

type RenderRef = (id: number, key: string) => ReactNode;

export interface FieldEntry {
  key: number;
  proposal: ChatProposal;
  status: FieldProposalStatus;
  error: string | null;
  /** Phase D: the decided card's frame (card-frame.tsx); missing = the card still acts. */
  frame?: CardFrame | null;
}

export interface FieldProposalListProps {
  entries: FieldEntry[];
  renderRef: RenderRef;
  renderPath?: RenderPath;
  onReadCurrent?: ReadCurrent;
  /** The write for one change (ChatPanel's approve); resolves when it is done, whatever the outcome. */
  onApprove: (key: number, rev: number | undefined, normalized: ChatProposal, traceFor: (title?: string) => string) => Promise<void> | void;
  onReject: (key: number) => void;
  onInvalid: (key: number) => void;
}

const GROUPED_KINDS = new Set(["person", "state", "priority", "path", "tags", "text"]);

/** A change that goes in the table: a valid suggestion in a short, scalar field. */
export function groupable(p: ChatProposal): boolean {
  const kind = proposalFieldKind(p.field);
  return !!kind && GROUPED_KINDS.has(kind) && approvable(p) !== null;
}

/** The answer's field cards: 2+ groupable changes in one table card, the rest (and a lone change) as single cards. */
export function FieldProposalList({ entries, renderRef, renderPath, onReadCurrent, onApprove, onReject, onInvalid }: FieldProposalListProps) {
  // A replaced or expired change is never part of a table that can still be applied: it shows as its own locked card.
  const grouped = entries.filter((e) => groupable(e.proposal) && e.frame?.status !== "replaced" && e.frame?.status !== "expired");
  const inGroup = grouped.length >= 2 ? new Set(grouped.map((e) => e.key)) : new Set<number>();
  const out: ReactNode[] = [];
  for (const e of entries) {
    if (inGroup.has(e.key)) {
      // The table goes where its first change was.
      if (e.key === grouped[0].key) {
        // The table is decided when every row is: one status, or "partly applied" for a mix.
        const f = grouped.every((g) => g.frame) ? grouped[0].frame! : null;
        const frame = f && { ...f, lock: true, status: grouped.every((g) => g.frame!.status === f.status) ? f.status : ("partial" as const) };
        out.push(
          <Framed key={`g${e.key}`} value={frame}>
            <FieldGroupCard
              entries={grouped}
              renderRef={renderRef}
              renderPath={renderPath}
              onReadCurrent={frame ? undefined : onReadCurrent}
              onApprove={onApprove}
              onReject={onReject}
            />
          </Framed>,
        );
      }
      continue;
    }
    // A locked copy is a fresh instance (the key changes) and reads nothing from Azure DevOps.
    const lock = !!e.frame?.lock;
    out.push(
      <Framed key={`${e.key}${lock ? "L" : ""}`} value={e.frame ?? null}>
        <CheckedFieldCard
          proposal={e.proposal}
          // Discarded: the suggestion as it was, dimmed; its frame says "Discarded".
          status={lock && e.status === "rejected" ? "idle" : e.status}
          error={lock ? null : e.error}
          renderRef={renderRef}
          renderPath={renderPath}
          onReadCurrent={lock ? undefined : onReadCurrent}
          onApprove={(rev, p, traceFor) => void onApprove(e.key, rev, p, traceFor)}
          onReject={() => onReject(e.key)}
          onInvalid={() => onInvalid(e.key)}
        />
      </Framed>,
    );
  }
  return <>{out}</>;
}

/** The suggested value as the table shows it. */
function shownValue(p: ChatProposal): string {
  const kind = proposalFieldKind(p.field);
  if (kind === "person") return p.displayName || p.newValue || t("chat.assignNone");
  if (kind === "tags") return `${p.mode === "remove" ? "−" : "+"}${p.newValue}`;
  if (kind === "path") return pathText(p.field, p.newValue);
  return p.newValue;
}

function FieldGroupCard({
  entries,
  renderRef,
  onReadCurrent,
  onApprove,
  onReject,
}: Omit<FieldProposalListProps, "onInvalid">) {
  const [checked, setChecked] = useState(() => new Set(entries.map((e) => e.key)));
  // The current value and revision per change (one read each, like the single card's).
  const [current, setCurrent] = useState<Record<number, { value: string; rev?: number }>>({});
  const [running, setRunning] = useState(false);
  const [ran, setRan] = useState(false);
  // The lock is set synchronously — two quick clicks don't get to see new state.
  const lock = useRef(false);

  useEffect(() => {
    if (!onReadCurrent) return;
    let live = true;
    for (const e of entries) {
      // Tags are added or removed: the whole tag list isn't the "before" of one tag.
      if (proposalFieldKind(e.proposal.field) === "tags") continue;
      onReadCurrent(e.proposal.workItemId, e.proposal.field).then(
        (r) => {
          const read = typeof r === "string" ? { value: r } : r;
          if (live) setCurrent((prev) => ({ ...prev, [e.key]: read }));
        },
        () => {},
      );
    }
    return () => {
      live = false;
    };
    // Once per card (the suggestions never change during the card's lifetime).
  }, []);

  if (entries.every((e) => e.status === "rejected") && !entries.every((e) => e.frame)) return <Rejected />;
  const open = entries.filter((e) => e.status === "idle");
  const selected = open.filter((e) => checked.has(e.key));

  async function approve(): Promise<void> {
    if (lock.current || selected.length === 0) return;
    lock.current = true;
    setRunning(true);
    // One at a time through the single card's write path: each change gets its own outcome and trace turn.
    for (const e of selected) {
      const p = approvable(e.proposal);
      if (!p) continue;
      await onApprove(e.key, current[e.key]?.rev, p, (title) => fieldTrace(p, title));
    }
    lock.current = false;
    setRunning(false);
    setRan(true);
  }

  const rows: ChangeRow[] = entries.map((e) => {
    const p = e.proposal;
    const old = current[e.key]?.value;
    const kind = proposalFieldKind(p.field);
    return {
      key: String(e.key),
      item: renderRef(p.workItemId, "r"),
      label: `#${p.workItemId}`,
      field: fieldTitle(p.field),
      // As the single card: once read, an empty value is "Unassigned" for a person and "–" otherwise.
      old: old === undefined ? undefined : !old ? (kind === "person" ? t("chat.assignNone") : "–") : kind === "path" ? pathText(p.field, old) : old,
      new: shownValue(p),
      on: checked.has(e.key) && e.status === "idle",
      locked: running || e.status !== "idle",
      ...(e.status === "applied"
        ? { res: "✓" }
        : e.status === "uncertain"
          ? { bad: t("chat.maybeSaved") }
          : e.status === "rejected"
            ? { res: t("chat.proposalRejected") }
            : e.error
              ? { bad: e.error }
              : {}),
    };
  });
  const items = new Set(entries.map((e) => e.proposal.workItemId)).size;

  return (
    <ProposalMessage>
      <div className="proposal" data-status={running ? "running" : open.length === 0 ? "done" : "idle"}>
        <div className="proposal-head">
          <h3 className="proposal-title">
            <AiLabel /> <span>{fill(t(items === 1 ? "chat.fieldGroupTitleOne" : "chat.fieldGroupTitle"), { n: entries.length, m: items })}</span>
          </h3>
        </div>
        <ChangeTable
          rows={rows}
          fields
          pick={(keys, on) =>
            setChecked((prev) => {
              const next = new Set(prev);
              for (const k of keys) if (on) next.add(Number(k));
              else next.delete(Number(k));
              return next;
            })
          }
        />
        {ran ? (
          <p className="proposal-tone" role="status">
            {changeSummary(rows)}
          </p>
        ) : null}
        {open.length > 0 ? (
          <Actions
            busy={running}
            blocked={selected.length === 0}
            approveLabel={fill(t("chat.applyN"), { n: selected.length })}
            onApprove={() => void approve()}
            onReject={() => {
              for (const e of open) onReject(e.key);
            }}
          />
        ) : null}
      </div>
    </ProposalMessage>
  );
}
