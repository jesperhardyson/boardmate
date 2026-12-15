import type { ReactNode } from "react";
import type { LinkProposal, MoveProposal, NodeProposal, PathRef, ProjectPathsResponse, WorkItemRef, WorkItemTypeAppearance } from "@boardmate/shared";
import type { CustomFieldProposal } from "@boardmate/shared/src/custom-fields";
import type { PlanProposal } from "@boardmate/shared/src/plan";
import { fill, t, type CardsStringKey } from "../i18n/en-cards";
import { fieldLabel } from "../i18n/en-chat-lazy";
import { Framed, type CardFrame } from "./card-frame";
import type { CardEntry, PendingChunk, PersistedPlanState, Settled } from "./chat-persistence";
import type { ChatPanelProps } from "./ChatPanel";
import { FieldProposalList, type FieldEntry } from "./FieldGroupCard";
import { AiLabel, type ChatProposal, type FieldProposalStatus } from "./FieldProposalCard";
import { CheckedLinkCard, CheckedMoveCard } from "./BatchProposalCards";
import { NodeProposalCard, type NodeProposalStatus } from "./NodeProposalCard";
import { CustomFieldCard } from "./CustomFieldCard";
import { CreateBatchCard } from "./CreateBatchCard";
import { ChatPlanCard } from "./ChatPlanCard";

// Phase D: the conversation's cards, under the answer they belong to (lazy, in the proposal-cards chunk, so the hub's
// initial script carries none of it). ChatPanel keeps the entries (chunks as they came, anchored to their question) and
// hands them here; the writes, the locks against double clicks and the trace turns are done here, through `ctx`.
// A decided card stays in its original look: the frame (card-frame.tsx) locks it and shows the status line. A card is
// "replaced" when a newer answer brings a card of the same kind for the same target; the 30 newest cards stay whole,
// older ones collapse to a one-line summary.

/** The newest cards kept whole; older ones collapse to a summary line. */
export const MAX_CARDS = 30;

/** ChatPanel's state and write paths for the cards. */
export interface CardCtx {
  p: ChatPanelProps;
  /** Every card in the conversation (replacement and the cap look across answers). */
  all: readonly CardEntry[];
  /** The latest entries, synchronously (the locks' state checks). */
  latest: () => readonly CardEntry[];
  update: (key: number, patch: Partial<CardEntry>) => void;
  /** A write starts: the card is no longer an untouched suggestion (saved at once). */
  touch: (key: number) => void;
  addTrace: (text: string, key: number) => void;
  setRef: (r: WorkItemRef) => void;
  addPath: (p: PathRef) => void;
  invalidatePaths: () => void;
  locks: { applying: Set<number>; rejected: Set<number>; sent: Set<number> };
  now: () => number;
  renderRef: (id: number, key: string) => ReactNode;
  renderPath: (kind: PathRef["kind"], path: string, text?: string) => ReactNode;
  types: ReadonlyMap<string, WorkItemTypeAppearance>;
  refs: ReadonlyMap<number, WorkItemRef>;
  defaultTeam?: string;
  pathOptions: { iteration: string[]; area: string[] };
  /** Sends a message as the user (a question card's answers). */
  ask: (text: string) => void;
}

const payloadOf = (c: PendingChunk): Record<string, unknown> => {
  const v = Object.entries(c).find(([k]) => k !== "type")?.[1];
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
};
const isField = (type: string) => type === "proposal" || type === "field-append" || type === "field-tags";

/** What a card is about: a newer card with the same target replaces an undecided older one. Charts have none. */
export function cardTarget(c: PendingChunk): string | null {
  if (c.type === "analytics-chart") return null;
  if (c.type === "plan-proposal") return "plan";
  const r = payloadOf(c);
  const kind = isField(c.type) || c.type === "field-proposal-v2" ? "f" : c.type;
  const what = r.field ?? (c.type === "field-tags" ? "System.Tags" : (r.kind ?? r.targetId ?? r.path ?? ""));
  return `${kind}:${r.workItemId ?? r.parentId ?? r.sourceId ?? r.suiteId ?? r.planId ?? r.parentPath ?? ""}:${what}`;
}

/** The frame of a decided (or replaced) card; null = the card still acts. */
export function frameOf(e: CardEntry, ctx: Pick<CardCtx, "all" | "renderRef" | "renderPath">): CardFrame | null {
  let status: CardFrame["status"] | undefined = e.settled?.status;
  if (!status && !e.touched && !e.busy) {
    const k = cardTarget(e.chunks[0]);
    if (k !== null && ctx.all.some((o) => o.at > e.at && !o.invalid && cardTarget(o.chunks[0]) === k)) status = "replaced";
    // A restored suggestion nobody decided on: never applied again (the user can ask again).
    else if (e.restored && k !== null) status = "expired";
  }
  if (!status) return null;
  return { ...e.settled, status, lock: !e.keep, renderRef: ctx.renderRef, renderPath: ctx.renderPath };
}

/** The field card's proposal from the chunk (replace, append or tag); anything else gives no card. */
function chunkProposal(c: PendingChunk): ChatProposal | null {
  const o = payloadOf(c);
  if (typeof o.workItemId !== "number") return null;
  const workItemId = o.workItemId;
  if (c.type === "field-tags") {
    return typeof o.tag === "string" && (o.op === "add" || o.op === "remove") ? { workItemId, field: "System.Tags", newValue: o.tag, mode: o.op } : null;
  }
  if (typeof o.field !== "string") return null;
  if (c.type === "field-append") return typeof o.addition === "string" ? { workItemId, field: o.field, newValue: o.addition, mode: "append" } : null;
  // A replace in another mode (a saved card from another version) isn't shown at all rather than misread.
  if (typeof o.newValue !== "string" || (o.mode !== undefined && o.mode !== "replace")) return null;
  const out: ChatProposal = { workItemId, field: o.field, newValue: o.newValue };
  // State: the type's valid states, text only (the card caps them).
  if (o.field === "System.State" && Array.isArray(o.allowed)) out.allowed = o.allowed.filter((x): x is string => typeof x === "string");
  // Assigned to: the person's name, text only and at most 200 characters — otherwise no card.
  if (o.field === "System.AssignedTo" && o.displayName !== undefined) {
    if (typeof o.displayName !== "string" || o.displayName.length > 200) return null;
    out.displayName = o.displayName;
  }
  return out;
}

/** The trace turn after an approved link (recognized by history-window.ts). */
function linkTrace({ sourceId, targetId, type, action }: LinkProposal): string {
  if (action === "remove") return fill(t("chat.traceUnlinked"), { a: sourceId, b: targetId });
  if (type === "related") return fill(t("chat.traceLinkedRelated"), { a: sourceId, b: targetId });
  const [child, parent] = type === "child" ? [targetId, sourceId] : [sourceId, targetId];
  return fill(t("chat.traceLinkedChild"), { child, parent });
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : t("error.generic"));
const isUncertain = (e: unknown) => (e as { uncertain?: unknown } | null)?.uncertain === true;
const noPaths = async (): Promise<ProjectPathsResponse | null> => null;
const nodeKindLabel = (kind: NodeProposal["kind"]) => t(kind === "iteration" ? "chat.nodeKindIteration" : "chat.nodeKindArea");

/** The order the kinds show in under an answer (as before the cards stayed). */
const RANK = ["field", "move-proposal", "link-proposal", "node-proposal", "field-proposal-v2", "reach", "plan-proposal", "create-proposal"];
const rank = (type: string) => {
  const i = RANK.indexOf(isField(type) ? "field" : type);
  return i < 0 ? 5 : i;
};

/** The kind's name in an older card's summary line. */
const kindName = (type: string) => t(`card.kind.${isField(type) || type === "field-proposal-v2" ? "field" : type.replace("-proposal", "")}` as CardsStringKey);

/** The field cards' write (the lock against double clicks, the trace turn and the outcome). */
/** A card that can no longer act: restored, replaced by a newer suggestion, or expired. */
const stale = (ctx: CardCtx, e: CardEntry | undefined) => !e || !!e.restored || ["replaced", "expired"].includes(frameOf(e, { ...ctx, all: ctx.latest() })?.status ?? "");

function approveField(ctx: CardCtx, key: number, rev: number | undefined, p: ChatProposal, traceFor: (title?: string) => string): Promise<void> {
  const { locks } = ctx;
  if (locks.applying.has(key) || locks.rejected.has(key)) return Promise.resolve();
  const target = ctx.latest().find((c) => c.key === key);
  if (!target || (target.status ?? "idle") !== "idle" || stale(ctx, target)) return Promise.resolve();
  locks.applying.add(key);
  ctx.touch(key);
  ctx.update(key, { status: "applying", error: null, busy: true });
  const { workItemId, field, newValue, mode } = p;
  const approved: ChatProposal = { workItemId, field, newValue, ...(mode ? { mode } : {}), ...(rev ? { rev } : {}) };
  return ctx.p.onApproveProposal(approved).then(
    (updated) => {
      ctx.update(key, { status: "applied", busy: false, settled: { status: "applied", at: ctx.now() } });
      // The chips show the work item as it ended up (otherwise old title/state until the next read).
      const fresh = updated?.id === workItemId ? updated : undefined;
      if (fresh) ctx.setRef(fresh);
      ctx.addTrace(traceFor(fresh?.title), key);
    },
    (e: unknown) => {
      // An addition that may have been saved: locked (no new Apply) and a trace turn; any other error can be retried.
      const uncertain = isUncertain(e);
      if (!uncertain) locks.applying.delete(key);
      else {
        ctx.addTrace(fill(t("chat.traceMaybeSaved"), { field: fieldLabel(field), id: workItemId }), key);
      }
      ctx.update(key, { status: uncertain ? "uncertain" : "idle", error: errorText(e), busy: false, ...(uncertain && { settled: { status: "uncertain" }, keep: true }) });
    },
  );
}

function rejectField(ctx: CardCtx, key: number): void {
  if (ctx.locks.applying.has(key) || stale(ctx, ctx.latest().find((c) => c.key === key))) return; // writing, or no longer current
  const idle = (ctx.latest().find((c) => c.key === key)?.status ?? "idle") === "idle";
  ctx.locks.rejected.add(key);
  if (idle) ctx.update(key, { status: "rejected", settled: { status: "discarded" } });
}

function approveNode(ctx: CardCtx, e: CardEntry, p: NodeProposal): void {
  const { locks, p: props } = ctx;
  const { key } = e;
  if (locks.applying.has(key) || locks.rejected.has(key) || (e.status ?? "idle") !== "idle" || !props.onCreateNode) return;
  locks.applying.add(key);
  ctx.touch(key);
  ctx.update(key, { status: "creating", error: null, busy: true, chunks: [{ type: "node-proposal", nodeProposal: p }] });
  const team = p.kind === "iteration" && p.addToTeam ? ctx.defaultTeam : undefined;
  // Decided synchronously right before the POST: discarded → no write, otherwise locked against Discard.
  const beforeSend = (): boolean => {
    if (locks.rejected.has(key)) return false;
    locks.sent.add(key);
    ctx.update(key, { sent: true });
    return true;
  };
  props.onCreateNode(p, team, beforeSend).then(
    (created) => {
      ctx.invalidatePaths();
      const ref: PathRef = { kind: p.kind, path: created.path };
      ctx.update(key, { status: "created", created, busy: false, settled: { status: "applied", at: ctx.now(), paths: [ref] } });
      ctx.addPath(ref);
      ctx.addTrace(fill(t("chat.traceNodeCreated"), { kind: nodeKindLabel(p.kind), path: created.path }), key);
    },
    (err: unknown) => {
      if (locks.rejected.has(key) && !locks.sent.has(key)) return; // discarded before the POST — nothing was written
      if (isUncertain(err)) {
        // May have been created: locked (no new Apply) and a trace turn.
        ctx.invalidatePaths();
        ctx.update(key, { status: "uncertain", error: errorText(err), busy: false, settled: { status: "uncertain" }, keep: true });
        ctx.addTrace(fill(t("chat.traceNodeMaybeCreated"), { kind: nodeKindLabel(p.kind), path: `${p.parentPath}\\${p.name}` }), key);
        return;
      }
      // Error → can be retried (and discarded).
      locks.applying.delete(key);
      locks.sent.delete(key);
      ctx.update(key, { status: "idle", error: errorText(err), sent: false, busy: false });
    },
  );
}

function rejectNode(ctx: CardCtx, e: CardEntry): void {
  const { locks } = ctx;
  if (locks.sent.has(e.key)) return; // the write is already on its way
  locks.rejected.add(e.key);
  ctx.update(e.key, { status: "rejected", busy: false, settled: { status: "discarded" } });
}

/** A plan's state from its card: busy while it runs, settled when it finished, stopped or was discarded. */
function planState(ctx: CardCtx, e: CardEntry, state: PersistedPlanState): void {
  let settled: Settled | undefined;
  if (state.phase === "rejected") settled = { status: "discarded" };
  else if (state.phase === "finished" || state.interrupted) {
    const ok = state.outcomes.every(([, o]) => o.status === "done");
    settled = { status: ok && state.phase === "finished" ? "applied" : "partial", at: ctx.now() };
  }
  ctx.update(e.key, {
    plan: state,
    busy: state.phase === "running" && !state.interrupted,
    ...(state.phase !== "review" && { touched: true as const }),
    // A plan that ran keeps its own card: per-step status and Try again (never a restored one).
    ...(settled && { settled, keep: state.phase === "rejected" || e.restored ? undefined : (true as const) }),
  });
}

/** One card in its frame. A locked copy is a fresh instance (the key changes), so it shows the original look. */
function Card({ e, ctx, frame }: { e: CardEntry; ctx: CardCtx; frame: CardFrame | null }): ReactNode {
  const { p } = ctx;
  const chunk = e.chunks[0];
  const raw = payloadOf(chunk);
  const lock = !!frame?.lock;
  const invalid = () => ctx.update(e.key, { invalid: true });
  const running = (busy: boolean) => {
    if (busy) ctx.touch(e.key);
    ctx.update(e.key, { busy });
  };
  // A write that may have gone through keeps its own card: the card's message says what to check.
  const settle = (s: Settled, keep?: boolean) =>
    ctx.update(e.key, { settled: { ...s, ...(s.status !== "discarded" && { at: ctx.now() }) }, busy: false, keep: keep || s.status === "uncertain" ? true : undefined });
  const trace = (text: string) => ctx.addTrace(text, e.key);
  switch (chunk.type) {
    case "move-proposal":
      return (
        <CheckedMoveCard
          raw={raw}
          onInvalid={invalid}
          renderRef={ctx.renderRef}
          renderPath={ctx.renderPath}
          onMove={(m, id) => p.onApproveProposal({ workItemId: id, field: m.field, newValue: m.value }).then(() => undefined)}
          onRunning={running}
          onDone={(m: MoveProposal, moved, failed, ids) => {
            if (moved === 0) return;
            // The card keeps its per-row outcome (✓ or the error) while it's shown.
            settle({ status: failed > 0 ? "partial" : "applied", ids: ids.slice(0, 50) }, true);
            const values = { n: moved, path: m.value, failed: failed > 0 ? fill(t("chat.traceMoveFailed"), { m: failed }) : "" };
            trace(fill(t(moved === 1 ? "chat.traceMovedOne" : "chat.traceMoved"), values));
          }}
          onReject={() => {
            ctx.touch(e.key);
            settle({ status: "discarded" });
          }}
        />
      );
    case "link-proposal":
      return p.onApplyLink ? (
        <CheckedLinkCard
          raw={raw}
          onInvalid={invalid}
          renderRef={ctx.renderRef}
          onApply={p.onApplyLink}
          onRunning={running}
          onDone={(l) => {
            settle({ status: "applied", ids: [l.sourceId, l.targetId] });
            trace(linkTrace(l));
          }}
          onReject={() => {
            ctx.touch(e.key);
            settle({ status: "discarded" });
          }}
        />
      ) : null;
    case "node-proposal":
      return p.onCreateNode ? (
        <NodeProposalCard
          proposal={raw as unknown as NodeProposal}
          // A discarded copy shows the suggestion as it was (its frame says so); a created one its new path.
          status={(lock && e.status === "rejected" ? "idle" : (e.status ?? "idle")) as NodeProposalStatus}
          error={e.error ?? null}
          created={e.created}
          rejectable={(e.status ?? "idle") === "idle" || (e.status === "creating" && !e.sent)}
          team={ctx.defaultTeam}
          renderPath={ctx.renderPath}
          onApprove={(np) => approveNode(ctx, e, np)}
          onReject={() => rejectNode(ctx, e)}
          onInvalid={invalid}
        />
      ) : null;
    case "field-proposal-v2":
      return p.onApplyCustomField ? (
        <CustomFieldCard
          proposal={raw}
          onApply={p.onApplyCustomField}
          onReadCurrent={lock ? undefined : p.onReadCurrent}
          onInvalid={invalid}
          onDone={trace}
          onBusy={running}
          onOutcome={(o) => {
            ctx.touch(e.key);
            const id = (raw as Partial<CustomFieldProposal>).workItemId;
            settle(o === "approved" ? { status: "applied", ...(typeof id === "number" && { ids: [id] }) } : { status: o === "failed" ? "uncertain" : "discarded" });
          }}
        />
      ) : null;
    case "plan-proposal":
      return p.onCreateWorkItem ? (
        <ChatPlanCard
          plan={raw as unknown as PlanProposal}
          onCreateWorkItem={p.onCreateWorkItem}
          onApproveProposal={p.onApproveProposal}
          onApplyLink={p.onApplyLink}
          onCreateNode={p.onCreateNode}
          team={ctx.defaultTeam}
          pathUrl={p.pathUrl}
          onCreatedItem={ctx.setRef}
          onNodeCreated={ctx.invalidatePaths}
          existing={ctx.refs}
          // A locked copy: the outcomes of a plan that ran, otherwise the suggestion as it was.
          persisted={lock && e.plan?.phase === "review" ? undefined : lock && e.plan?.phase === "rejected" ? undefined : e.plan}
          workItemUrl={p.workItemUrl}
          onInvalid={invalid}
          onPersist={(state) => planState(ctx, e, state)}
          onTrace={trace}
        />
      ) : null;
    case "create-proposal":
      return p.onCreateWorkItem ? (
        <CreateBatchCard
          raws={e.chunks.map(payloadOf)}
          onInvalid={invalid}
          appearanceFor={(type) => ctx.types.get(type)}
          renderRef={ctx.renderRef}
          workItemUrl={p.workItemUrl}
          onCreate={p.onCreateWorkItem}
          onRunning={running}
          knownPaths={ctx.pathOptions}
          loadPaths={lock ? noPaths : (p.loadPaths ?? noPaths)}
          renderPath={ctx.renderPath}
          onCreated={(item) => {
            // The card's conversation is gone (New conversation): nothing of it reaches the new one.
            if (!ctx.latest().some((c) => c.key === e.key)) return;
            ctx.setRef({ id: item.id, title: item.title, type: item.type, state: item.state });
            const ids = [...(ctx.latest().find((c) => c.key === e.key)?.settled?.ids ?? []), item.id].slice(0, 50);
            ctx.update(e.key, { settled: { status: "partial", at: ctx.now(), ids }, keep: true });
            trace(fill(t("chat.traceCreated"), { id: item.id, title: item.title }));
          }}
          onMaybeCreated={(title) => trace(fill(t("chat.traceMaybeCreated"), { title }))}
          onOutcome={(o) => {
            ctx.touch(e.key);
            const s = ctx.latest().find((c) => c.key === e.key)?.settled;
            if (o === "rejected") settle({ status: "discarded" });
            // The card keeps its rows' outcomes (links, errors and Try again) while it's shown.
            else if (o === "approved") settle({ status: "applied", ids: s?.ids }, true);
            else if (s) settle({ ...s, status: "partial" }, true);
          }}
        />
      ) : null;
    default: {
      const Reach = p.reachCards;
      return __REACH_CARDS__ && Reach ? (
        <Reach entries={[{ key: e.key, raw: chunk as never, conv: 0 }]} renderRef={ctx.renderRef} onTrace={trace} conv={{ current: 0 }} onSettle={(s) => settle(s)} onRunning={running} />
      ) : null;
    }
  }
}

/** One answer's cards: the field cards together (two or more short changes in one table), then the others. */
export function CardStack({ entries, ctx }: { entries: readonly CardEntry[]; ctx: CardCtx }) {
  const cut = ctx.all.length - MAX_CARDS;
  const fields: (FieldEntry & { frame: CardFrame | null })[] = [];
  const out: [number, ReactNode][] = [];
  for (const e of entries) {
    if (e.invalid) continue;
    const frame = frameOf(e, ctx);
    if (e.summary || (ctx.all.indexOf(e) < cut && !e.busy)) {
      // An older card: one line with its kind and outcome; an undecided one can no longer be applied.
      out.push([
        -1,
        <div key={e.key} className="msg proposal-msg">
          <p className="card-summary">
            <AiLabel /> {kindName(e.chunks[0].type)}
            {e.chunks[0].type !== "analytics-chart" && ` · ${t(`card.${frame?.status ?? "expired"}` as CardsStringKey)}`}
          </p>
        </div>,
      ]);
      continue;
    }
    if (e.chunks[0].type === "question-card") {
      // The question card is the hub's own lazy part (ChatPanel's questionCard): without it, no card.
      const QuestionCard = ctx.p.questionCard;
      if (!QuestionCard) continue;
      out.push([
        8,
        <QuestionCard
          key={e.key}
          raw={payloadOf(e.chunks[0])}
          settled={e.settled ?? (frame ? { status: "expired" } : undefined)}
          live={!e.restored}
          onSettle={(s) => ctx.update(e.key, { settled: { ...s, at: ctx.now() } })}
          onAnswer={ctx.ask}
          onInvalid={() => ctx.update(e.key, { invalid: true })}
        />,
      ]);
      continue;
    }
    if (isField(e.chunks[0].type)) {
      const proposal = chunkProposal(e.chunks[0]);
      if (proposal) fields.push({ key: e.key, proposal, status: (e.status ?? "idle") as FieldProposalStatus, error: e.error ?? null, frame });
      continue;
    }
    out.push([
      rank(e.chunks[0].type),
      <Framed key={`${e.key}${frame?.lock ? "L" : ""}`} value={frame}>
        <Card e={e} ctx={ctx} frame={frame} />
      </Framed>,
    ]);
  }
  if (fields.length > 0) {
    out.push([
      0,
      <FieldProposalList
        key="f"
        entries={fields}
        renderRef={ctx.renderRef}
        onApprove={(key, rev, p, traceFor) => approveField(ctx, key, rev, p, traceFor)}
        onReject={(key) => rejectField(ctx, key)}
        onReadCurrent={ctx.p.onReadCurrent}
        renderPath={ctx.renderPath}
        onInvalid={(key) => ctx.update(key, { invalid: true })}
      />,
    ]);
  }
  return <>{out.sort((a, b) => a[0] - b[0]).map(([, node]) => node)}</>;
}
