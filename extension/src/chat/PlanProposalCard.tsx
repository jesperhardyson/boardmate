import { useEffect, useRef, useState } from "preact/hooks";
import type { WorkItemRef } from "@boardmate/shared";
import {
  checkPlanProposal,
  dependentsOf,
  PLAN_CONFIRM_OVER,
  planWriteCount,
  refIndex,
  rowKey,
  stepDependencies,
  stepKey,
  type PlanProposal,
  type PlanStep,
} from "@boardmate/shared/src/plan";
import { similarChild } from "@boardmate/shared/src/similar";
import { MAX_TITLE_LENGTH } from "@boardmate/shared";
import { fieldTitle } from "../i18n/en-field-names";
import { fill, t, type PlanStringKey } from "../i18n/en-plan";
import { AiLabel, ProposalMessage, useInvalid } from "./FieldProposalCard";
import { ChangeTable, pathText, type ChangeRow } from "./ChangeTable";
import { retryableKeys, runPlan, type PlanDeps, type StepOutcome } from "./plan-runner";
import type { PersistedPlanState } from "./chat-persistence";
import { checkPersistedPlanState, planTrace } from "./plan-state";
import { useLocked } from "./card-frame";
import "./plan-card.css";

export type { PersistedPlanState } from "./chat-persistence";

export interface PlanProposalCardProps {
  /** Unchecked from the stream: the card checks it, invalid → no card. */
  plan: PlanProposal;
  /** Without isMaybeCreated the create and node writers' "may have been created" is recognized here. */
  deps: Omit<PlanDeps, "isMaybeCreated"> & Partial<Pick<PlanDeps, "isMaybeCreated">>;
  /** Known work items (for "Similar to #id" and titles for #id), as a list or as the chat's refs map. */
  existing?: readonly WorkItemRef[] | ReadonlyMap<number, WorkItemRef>;
  /** Saved state after a reload: the card shows read-only with the outcomes. */
  persisted?: PersistedPlanState;
  onPersist: (state: PersistedPlanState) => void;
  /** A trace turn for the history: when the run is done, and once after a reload in the middle of a run. */
  onTrace: (text: string) => void;
  onReject?: () => void;
  workItemUrl?: (id: number) => string | undefined;
  /** The default team (node steps with addToTeam). */
  team?: string;
  /** The sprint board for a created sprint in the team; if missing no link is shown. */
  sprintUrl?: (path: string) => string | undefined;
  /** The card rejected the suggestion and shows nothing (ChatPanel then doesn't wait for it). */
  onInvalid?: () => void;
}

type Phase = "review" | "confirm" | "running" | "finished" | "rejected" | "reloaded";
type Group = Extract<PlanStep, { kind: "move" | "bulk" }>;

const isGroup = (s: PlanStep): s is Group => s.kind === "move" || s.kind === "bulk";
const keysOf = (s: PlanStep, i: number): string[] => (isGroup(s) ? s.items.map((it) => rowKey(i, it.id)) : [stepKey(i)]);
const FINAL = new Set(["done", "failed", "skipped", "maybe-created", "not-run"]);
const isBad = (o: StepOutcome | undefined) => o?.status === "failed" || o?.status === "maybe-created";
/** "+" for add, "−" for remove (tags and other multi-value fields). */
const sign = (mode: string) => (mode === "remove" ? "−" : mode === "add" ? "+" : "");
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** Known English type names get a plural ("User Stories"); others (e.g. custom types) show as they are. */
const EN_TYPE = /^(User Story|Task|Bug|Feature|Epic|Issue|Product Backlog Item|Test Case|Requirement|Impediment)$/;

/** "{n} x|{n} y": the first part for 1, the second otherwise. */
const plural = (s: string, n: number) => fill(s.split("|")[n === 1 ? 0 : 1] ?? s, { n });
const day = (d: string | undefined) => {
  const m = /^\d{4}-(\d\d)-(\d\d)$/.exec(d ?? "");
  return m ? `${MONTHS[Number(m[1]) - 1]} ${Number(m[2])}` : d;
};
/** A node's dates: "Oct 22 – Oct 25". */
const period = (p: { startDate?: string; finishDate?: string }) => [day(p.startDate), day(p.finishDate)].filter(Boolean).join(" – ");
const cut = (s: string) => (s.length > 32 ? `${s.slice(0, 30)}…` : s);
const join = (parts: string[]) => parts.slice(0, -1).join(", ") + (parts.length > 1 ? " and " : "") + parts[parts.length - 1];

/** "9 User Stories and 19 Tasks", the types in order. */
function typeList(rows: { type: string }[]): string {
  const n = new Map<string, number>();
  for (const r of rows) n.set(r.type, (n.get(r.type) ?? 0) + 1);
  return join([...n].map(([type, k]) => `${k} ${k > 1 && EN_TYPE.test(type) ? `${type.replace(/y$/, "ie")}s` : type}`));
}

/** Breakdown per type; with parents in the list "… and their …". */
function breakdown(s: Group): string {
  const ids = new Set(s.items.map((it) => it.id));
  const kids = s.items.filter((it) => it.parent !== undefined && ids.has(it.parent));
  if (kids.length === 0) return typeList(s.items);
  return fill(t("plan.their"), { parents: typeList(s.items.filter((it) => !kids.includes(it))), children: typeList(kids) });
}

/** Steps with an existing child with a similar title (unchecked from the start). */
function similarSteps(plan: PlanProposal, existing: readonly WorkItemRef[]): Map<number, WorkItemRef> {
  const out = new Map<number, WorkItemRef>();
  if (!existing.length) return out;
  // The parent itself (e.g. "based on feature 12") never counts as similar.
  const parents = new Set(plan.steps.map((s) => (s.kind === "create" ? s.proposal.parentId : undefined)));
  const others = existing.filter((r) => !parents.has(r.id));
  plan.steps.forEach((s, i) => {
    if (s.kind !== "create") return;
    const like = similarChild(s.proposal.title, others);
    if (like) out.set(i, like);
  });
  return out;
}

function initialSelection(plan: PlanProposal, similar: Map<number, WorkItemRef>): Set<string> {
  const off = new Set<number>();
  for (const i of similar.keys()) {
    off.add(i);
    for (const d of dependentsOf(plan, i)) off.add(d);
  }
  const out = new Set<string>();
  plan.steps.forEach((s, i) => {
    if (!off.has(i)) for (const k of keysOf(s, i)) out.add(k);
  });
  return out;
}

function statusText(o: StepOutcome | undefined, reloaded: boolean): string | null {
  if (!o) return reloaded ? t("plan.status.reloaded") : null;
  if (o.status === "failed") return fill(t("plan.status.failed"), { error: o.error ?? "" });
  if (reloaded && (o.status === "running" || o.status === "pending")) return t("plan.status.reloaded");
  return t(`plan.status.${o.status}` as PlanStringKey);
}

/** A work item as a link in a new tab (or text without a URL). */
const itemLink = (text: string, href: string | undefined) =>
  href ? (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {text}
    </a>
  ) : (
    text
  );

/**
 * The plan card: one approval for several steps. Nothing runs until
 * "Run plan" (and the confirmation above 10 writes) is clicked. Everything from
 * the model shows as text; references "(n)" show as readable text, never raw.
 * The runner (plan-runner) runs exactly the selected steps and rows. The state is saved
 * continuously via onPersist.
 */
export function PlanProposalCard(props: PlanProposalCardProps) {
  const { onPersist, onTrace, onReject, workItemUrl, team, sprintUrl } = props;
  // Saved state from sessionStorage: only a valid state is used (otherwise no card is shown).
  const [persisted] = useState(() => (props.persisted ? checkPersistedPlanState(props.persisted) : undefined));
  // Phase D: a locked copy (decided, replaced or restored) shows the plan without its buttons.
  const frozen = useLocked();
  const deps: PlanDeps = {
    ...props.deps,
    // The create and node writers' "may have been created" both carry uncertain (no import of the writers here).
    isMaybeCreated: props.deps.isMaybeCreated ?? ((e) => (e as { uncertain?: unknown } | null)?.uncertain === true),
  };
  const [plan] = useState(() => checkPlanProposal(props.plan));
  useInvalid(!plan || persisted === null, props.onInvalid);
  const known = props.existing && "values" in props.existing ? [...props.existing.values()] : (props.existing ?? []);
  const [similar] = useState(() => (plan ? similarSteps(plan, known) : new Map<number, WorkItemRef>()));
  const [titles, setTitles] = useState<Map<number, string>>(() => new Map(persisted?.titles ?? []));
  const [selected, setSelected] = useState<Set<string>>(() =>
    persisted ? new Set(persisted.selected) : plan ? initialSelection(plan, similar) : new Set(),
  );
  // A step that was running when the page unloaded may have gone through: never "not run".
  const [outcomes, setOutcomes] = useState<Map<string, StepOutcome>>(
    () =>
      new Map(
        (persisted?.outcomes ?? []).map(([k, o]): [string, StepOutcome] =>
          o.status === "running" || o.status === "pending" ? [k, { status: "maybe-created" }] : [k, o],
        ),
      ),
  );
  const [phase, setPhase] = useState<Phase>(() =>
    persisted?.phase === "running" ? "reloaded" : persisted?.phase === "finished" ? "finished" : persisted?.phase === "rejected" ? "rejected" : "review",
  );
  /** The steps with a failed (or uncertain) row or step. */
  const failing = (outs: ReadonlyMap<string, StepOutcome>) =>
    plan?.steps.flatMap((s, i) => (keysOf(s, i).some((k) => isBad(outs.get(k))) ? [i] : [])) ?? [];
  // K7: the expanded steps. All start collapsed — except a plan of one step with a list of work items;
  // a step with a failure opens by itself (also after a reload).
  const [open, setOpen] = useState<Set<number>>(() => new Set(plan?.steps.length === 1 && isGroup(plan.steps[0]) ? [0] : failing(outcomes)));
  const ctrl = useRef<AbortController | null>(null);
  const runningRef = useRef(false);
  const prior = useRef<Map<string, StepOutcome>>(new Map());

  // Cancel a running run if the card unmounts (the plan is left incomplete, as with Cancel the rest).
  useEffect(() => () => ctrl.current?.abort(), []);

  // A phase change (Run, Cancel, Try again …) unmounts the button that had focus: move focus to the heading.
  const heading = useRef<HTMLHeadingElement>(null);
  const firstPhase = useRef(true);
  useEffect(() => {
    if (firstPhase.current) firstPhase.current = false;
    else heading.current?.focus();
  }, [phase]);

  // A reload in the middle of a run: one trace turn about what managed to run, once.
  useEffect(() => {
    if (!plan || !persisted || persisted.phase !== "running" || persisted.interrupted) return;
    // The outcomes after the conversion above: a step that was running counts as "may have been created".
    onTrace(planTrace("chat.tracePlanInterrupted", outcomes));
    onPersist({ ...persisted, interrupted: true });
  }, []);

  if (!plan || persisted === null) return null;

  const persist = (next: Partial<PersistedPlanState>) =>
    onPersist({
      ...(persisted?.interrupted ? { interrupted: true as const } : {}),
      selected: [...selected],
      outcomes: [...outcomes],
      phase: phase === "finished" || phase === "rejected" ? phase : phase === "running" ? "running" : "review",
      ...(titles.size > 0 ? { titles: [...titles] } : {}),
      ...next,
    });

  if (phase === "rejected") {
    return (
      <ProposalMessage>
        <div className="proposal is-done">
          <p className="proposal-done proposal-tone">{t("plan.rejected")}</p>
        </div>
      </ProposalMessage>
    );
  }

  const effective: PlanProposal = {
    ...plan,
    steps: plan.steps.map((s, i) => (s.kind === "create" && titles.has(i) ? { ...s, proposal: { ...s.proposal, title: titles.get(i)! } } : s)),
  };
  const writes = planWriteCount(effective, selected);
  const editable = phase === "review" || phase === "confirm";
  const reloaded = phase === "reloaded";
  const picked = (s: PlanStep, i: number) => keysOf(s, i).filter((k) => selected.has(k));

  /** Already done or may have been created: shown with the outcome and can't be selected again. */
  const locked = (k: string) => {
    const st = outcomes.get(k)?.status;
    return st === "done" || st === "maybe-created";
  };

  /** A dependency that's neither selected now nor done earlier. */
  const blockedBy = (i: number): number | undefined =>
    stepDependencies(plan.steps[i]).find((d) => !selected.has(stepKey(d)) && outcomes.get(stepKey(d))?.status !== "done");

  /** A reference as readable text: "#12 Title", a path, or "Sprint x (created in step 1)". */
  const refLabel = (ref: unknown): string => {
    const i = refIndex(ref);
    if (i === null) {
      const title = known.find((r) => r.id === ref)?.title;
      return typeof ref === "number" ? `#${ref}${title ? ` ${cut(title)}` : ""}` : String(ref);
    }
    const s = effective.steps[i];
    const what =
      s.kind === "node"
        ? fill(t(`plan.ref.${s.proposal.kind}`), { name: s.proposal.name })
        : fill(t("plan.ref.create"), { title: s.kind === "create" ? cut(s.proposal.title) : "" });
    return fill(t("plan.ref"), { what, n: i + 1 });
  };

  const toggleStep = (i: number, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(stepKey(i));
      else {
        next.delete(stepKey(i));
        for (const d of dependentsOf(plan, i)) for (const k of keysOf(plan.steps[d], d)) next.delete(k);
      }
      return next;
    });
  };
  const toggleKeys = (keys: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of keys) if (on && !locked(k)) next.add(k); else next.delete(k);
      return next;
    });

  async function run(): Promise<void> {
    if (runningRef.current) return; // double click: the plan runs once
    runningRef.current = true;
    const controller = new AbortController();
    ctrl.current = controller;
    // Outcomes for what doesn't run now (earlier successes, may have been created …) are kept.
    const live = new Map([...outcomes].filter(([k]) => !selected.has(k)));
    setOutcomes(new Map(live));
    setPhase("running");
    persist({ phase: "running", outcomes: [...live] });
    const result = await runPlan(
      effective,
      selected,
      deps,
      (key, o) => {
        live.set(key, o);
        setOutcomes(new Map(live));
        onPersist({ selected: [...selected], outcomes: [...live], phase: "running", ...(titles.size > 0 ? { titles: [...titles] } : {}) });
      },
      controller.signal,
      prior.current,
    );
    for (const [k, o] of result) live.set(k, o);
    runningRef.current = false;
    setOutcomes(new Map(live));
    setOpen((prev) => new Set([...prev, ...failing(live)]));
    setPhase("finished");
    onPersist({ selected: [...selected], outcomes: [...live], phase: "finished", ...(titles.size > 0 ? { titles: [...titles] } : {}) });
    onTrace(planTrace("chat.tracePlan", live));
  }

  /** A new approval for what remains: successful outcomes are kept (IDs for references). */
  const reapprove = (keys: Set<string>) => {
    prior.current = new Map([...outcomes].filter(([, o]) => o.status === "done"));
    setSelected(keys);
    setPhase("review");
  };

  const counts = { done: 0, failed: 0, skipped: 0 };
  let total = 0;
  for (const o of outcomes.values()) {
    if (o.status === "done") counts.done++;
    else if (o.status === "failed" || o.status === "maybe-created") counts.failed++;
    else if (o.status === "skipped") counts.skipped++;
  }
  for (const k of selected) if (!prior.current.has(k)) total++;
  const isFinal = (k: string) => FINAL.has(outcomes.get(k)?.status ?? "");
  const finished = [...selected].filter((k) => !prior.current.has(k) && isFinal(k)).length;
  const created = [...outcomes.values()].map((o) => o.createdId).filter((id): id is number => id !== undefined);
  // Run remaining: only what never started and whose dependencies succeeded (or also run now).
  const remainingSteps = new Set<number>();
  const remaining: string[] = [];
  plan.steps.forEach((s, i) => {
    const open = picked(s, i).filter((k) => !outcomes.has(k) || outcomes.get(k)!.status === "not-run");
    const ok = stepDependencies(s).every((d) => outcomes.get(stepKey(d))?.status === "done" || remainingSteps.has(d));
    if (open.length > 0 && ok) {
      remainingSteps.add(i);
      remaining.push(...open);
    }
  });
  const retry = phase === "finished" ? retryableKeys(outcomes, plan) : new Set<string>();

  // The heading's chips (review) and the outcome (afterwards), counted on the steps.
  const chips: Record<string, number> = { sprint: 0, area: 0, create: 0, move: 0, field: 0, link: 0, unlink: 0, remove: 0 };
  const outcome: string[] = [];
  let made = 0;
  let other = 0;
  plan.steps.forEach((s, i) => {
    const n = picked(s, i).length;
    if (s.kind === "node") chips[s.proposal.kind === "area" ? "area" : "sprint"] += n;
    else if (s.kind === "link") chips[s.action === "remove" ? "unlink" : "link"] += n;
    else chips[s.kind === "bulk" ? "field" : s.kind] += n;
    if ((s.kind === "field" || s.kind === "bulk") && s.mode === "remove") chips.remove += n;
    const ran = keysOf(s, i).filter((k) => outcomes.has(k));
    const ok = ran.filter((k) => outcomes.get(k)!.status === "done").length;
    if (isGroup(s)) {
      if (ran.length) outcome.push(fill(t(`plan.done.${s.kind}`), { done: ok, n: ran.length }));
    } else if (s.kind === "node") {
      if (ok) outcome.push(fill(t(`plan.done.${s.proposal.kind}`), { name: s.proposal.name }));
    } else if (s.kind === "create") made += ok;
    else other += ok;
  });
  if (made) outcome.push(plural(t("plan.done.create"), made));
  if (other) outcome.push(plural(t("plan.done.other"), other));

  // The footer's consequence: true to the runner (in order; a failed step skips what builds on it).
  const chosen = plan.steps.flatMap((s, i) => (picked(s, i).length ? [i] : []));
  let order = t(chosen.some((i) => stepDependencies(plan.steps[i]).length) ? "plan.order.deps" : "plan.order.free");
  const root = plan.steps[chosen[0]];
  const after = chosen.slice(1);
  if (after.length && after.every((i) => dependentsOf(plan, chosen[0]).includes(i)) && (root.kind === "node" || root.kind === "create")) {
    order = fill(t("plan.order.first"), {
      what: root.kind === "node" ? t(`plan.first.${root.proposal.kind}`) : fill(t("plan.first.create"), { type: root.proposal.type }),
      rest: t(after.every((i) => plan.steps[i].kind === "move") ? "plan.rest.move" : "plan.rest.any"),
    });
  }

  const headline = (s: PlanStep, i: number): string => {
    if (s.kind === "node") return t(`plan.head.${s.proposal.kind}`);
    if (s.kind === "create") return fill(t("plan.head.create"), { type: s.proposal.type });
    if (s.kind === "link") return t(s.action === "remove" ? "plan.head.unlink" : "plan.head.link");
    return plural(t(`plan.head.${s.kind}`), picked(s, i).length);
  };

  /** The step's status in the run: done/error/skipped, running or waiting. */
  const stepState = (s: PlanStep, i: number): string | undefined => {
    if (editable) return undefined;
    const st = picked(s, i).map((k) => outcomes.get(k)?.status);
    if (st.length === 0) return "off";
    if (st.some((x) => x === "failed" || x === "maybe-created")) return "failed";
    if (st.every((x) => x === "done")) return "done";
    if (st.every((x) => x === "skipped" || x === "not-run" || (reloaded && !x))) return "skipped";
    if (phase !== "running") return "skipped"; // cancelled: nothing is running anymore
    return st.some((x) => x) ? "running" : "pending";
  };

  /** A row's outcome in the table: only for what is (or was) part of the run. */
  const rowRes = (k: string): Partial<ChangeRow> => {
    if (editable ? !locked(k) : !selected.has(k)) return {};
    const o = outcomes.get(k);
    if (isBad(o)) return { bad: o!.status === "failed" ? o!.error ?? "" : t("plan.status.maybe-created") };
    const res = o?.status === "done" ? "✓" : statusText(o, reloaded) ?? (phase === "running" ? t("plan.status.pending") : null);
    return res ? { res } : {};
  };
  /** What the step does, one row per work item: old (when known) → new, and the outcome. */
  const rowsOf = (s: PlanStep, i: number, blocked: boolean): ChangeRow[] => {
    const k = stepKey(i);
    if (isGroup(s)) {
      const ids = new Set(s.items.map((it) => it.id));
      const to = s.kind === "move" ? (refIndex(s.value) !== null ? refLabel(s.value) : pathText(s.field, s.value)) : sign(s.mode) + s.newValue;
      return s.items.map((it) => {
        const key = rowKey(i, it.id);
        const label = fill(t("plan.pickRow"), { id: it.id, title: it.title });
        return {
          key,
          item: itemLink(label, workItemUrl?.(it.id)),
          label,
          field: fieldTitle(s.field),
          // The row's value before: the iteration (move) or the state (System.State); otherwise not known.
          old: s.kind === "move" ? it.current && pathText(s.field, it.current) : s.field === "System.State" ? it.current : "",
          new: to,
          child: it.parent !== undefined && ids.has(it.parent),
          on: selected.has(key),
          locked: !editable || blocked || locked(key),
          ...rowRes(key),
        };
      });
    }
    if (s.kind === "field" || s.kind === "link") {
      // One row: the work item, and the field's or the link's value before → after.
      const f = s.kind === "field";
      const v = f ? (refIndex(s.newValue) !== null ? refLabel(s.newValue) : s.newValue) : `${t(`plan.linkType.${s.type}`)}: ${refLabel(s.target)}`;
      const off = f ? s.mode === "remove" : s.action === "remove";
      const label = refLabel(f ? s.target : s.source);
      return [{ key: k, item: label, label, field: f ? fieldTitle(s.field) : t("plan.head.link"), old: off ? v : "", new: off ? "—" : (f ? sign(s.mode) : "") + v, ...rowRes(k) }];
    }
    return [];
  };

  /** The step's content under the heading (always visible). */
  const body = (s: PlanStep, i: number) => {
    switch (s.kind) {
      case "node": {
        const p = s.proposal;
        const path = outcomes.get(stepKey(i))?.createdPath;
        const href = path && p.kind === "iteration" && p.addToTeam ? sprintUrl?.(path) : undefined;
        return (
          <>
            <p className="plan-desc proposal-tone">{[p.name, period(p)].filter(Boolean).join(" · ")}</p>
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {t("plan.board")}
              </a>
            ) : null}
          </>
        );
      }
      case "create": {
        const p = s.proposal;
        const like = similar.get(i);
        return (
          <>
            {editable ? (
              <input
                type="text"
                className="plan-title"
                maxLength={MAX_TITLE_LENGTH}
                aria-label={t("plan.titleField")}
                value={titles.get(i) ?? p.title}
                onInput={(e) => {
                  const v = e.currentTarget.value;
                  setTitles((prev) => new Map(prev).set(i, v));
                }}
              />
            ) : (
              <p className="plan-desc">{titles.get(i) ?? p.title}</p>
            )}
            <p className="plan-chips">
              {(
                [
                  ["plan.under", s.parent ?? p.parentId],
                  ["plan.inSprint", s.iterationRef ?? p.iterationPath],
                  ["plan.inArea", s.areaRef ?? p.areaPath],
                ] as const
              ).map(([k, ref]) =>
                ref === undefined ? null : (
                  <span key={k} className="plan-chip">
                    {fill(t(k), { ref: refLabel(ref) })}
                  </span>
                ),
              )}
            </p>
            {editable && p.unusualParentType ? (
              <p className="plan-note plan-warn">{fill(t("plan.unusual"), { type: p.type, parent: p.unusualParentType })}</p>
            ) : null}
            {editable && like ? <p className="proposal-tone plan-note">{fill(t("plan.similar"), { id: like.id, title: like.title })}</p> : null}
          </>
        );
      }
      case "field": {
        const tag = s.field === "System.Tags" && (s.mode === "add" || s.mode === "remove");
        const target = refLabel(s.target);
        const value = refIndex(s.newValue) !== null ? refLabel(s.newValue) : s.newValue;
        return (
          <p className="plan-desc">
            {tag
              ? fill(t(s.mode === "add" ? "plan.desc.tagAdd" : "plan.desc.tagRemove"), { value, target })
              : fill(t("plan.desc.field"), { field: fieldTitle(s.field), target, value })}
          </p>
        );
      }
      case "link":
        return (
          <p className="plan-desc">
            {fill(t("plan.desc.link"), {
              source: refLabel(s.source),
              target: refLabel(s.target),
              type: t(`plan.linkType.${s.type}` as PlanStringKey),
            })}
          </p>
        );
      default: {
        const paths = new Set(s.items.map((it) => it.current));
        const from = s.backlog
          ? fill(t("plan.fromBacklog"), { path: s.backlog })
          : s.kind === "move" && paths.size === 1 && s.items[0].current
            ? s.items[0].current
            : t("plan.fromPicked");
        const to = s.kind === "move" ? refLabel(s.value) : `${fieldTitle(s.field)}: ${sign(s.mode)}${s.newValue}`;
        return (
          <>
            <p className="plan-chips">
              <span className="plan-chip">{from}</span>
              <span aria-hidden="true">→</span>
              <span className="plan-chip is-to">{to}</span>
            </p>
            <p className="proposal-tone">
              {breakdown(s)}.{s.backlog ? ` ${t("plan.backlogNote")}` : ""}
            </p>
          </>
        );
      }
    }
  };

  /** K7: exactly what the step does, shown when the step is expanded. Expanding never changes what runs. */
  const details = (s: PlanStep, i: number, blocked: boolean) => {
    if (s.kind !== "node") return <ChangeTable rows={rowsOf(s, i, blocked)} pick={editable && isGroup(s) ? toggleKeys : undefined} />;
    const p = s.proposal;
    return (
      <>
        <dl className="plan-grid">
          {(
            [
              ["plan.name", p.name],
              ["plan.period", period(p)],
              ["plan.place", `${p.parentPath}\\${p.name}`],
            ] as const
          ).map(([k, v]) =>
            v ? (
              <div key={k}>
                <dt>{t(k)}</dt>
                <dd>{v}</dd>
              </div>
            ) : null,
          )}
        </dl>
        {p.kind === "iteration" && p.addToTeam && team ? <p className="plan-note proposal-tone">{fill(t("plan.addToTeam"), { team })}</p> : null}
      </>
    );
  };

  const chipList = Object.entries(chips)
    .filter(([, n]) => n)
    .map(([k, n]) => plural(t(`plan.chip.${k}` as PlanStringKey), n));
  if (!chips.unlink && !chips.remove) chipList.push(t("plan.chip.none"));

  // K6: a plan of several bulk changes is one table (with a Field column and filters) instead of steps.
  const table = plan.steps.length > 1 && plan.steps.every(isGroup);
  const items = new Set([...selected].map((k) => k.split(":")[1])).size;
  // The footer's sum names the first failure: "— #53: locked".
  const firstBad = [...outcomes].find(([, o]) => isBad(o));
  const reason = firstBad
    ? ` — ${firstBad[0].includes(":") ? `#${firstBad[0].split(":")[1]}: ` : ""}${firstBad[1].error ?? t("plan.status.maybe-created")}`
    : "";

  return (
    <ProposalMessage>
      <div className="proposal plan-card" data-phase={phase}>
        <div className="plan-head">
          <p className="plan-eyebrow">
            {editable ? <AiLabel /> : null}{" "}
            {editable && table
              ? fill(t("plan.eyebrow.changes"), { n: writes, m: items })
              : fill(t(`plan.eyebrow.${editable ? "review" : phase}` as PlanStringKey), { n: plan.steps.length })}
          </p>
          <h3 className="proposal-title" tabIndex={-1} ref={heading}>
            {/* The model's summary: a raw reference "(n)" becomes "(step n)". */}
            {phase === "finished" ? outcome.join(", ") || t("plan.done.none") : plan.summary.replace(/\((\d+)\)/g, "(step $1)")}
          </h3>
          {editable ? (
            <ul className="plan-chips">
              {chipList.map((c) => (
                <li key={c} className="plan-chip">
                  {c}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {reloaded ? <p className="proposal-tone">{t("plan.reloadedNote")}</p> : null}
        {table ? (
          <ChangeTable rows={plan.steps.flatMap((s, i) => rowsOf(s, i, false))} fields pick={editable ? toggleKeys : undefined} />
        ) : (
          <ol className="plan-steps" role="list">
            {plan.steps.map((s, i) => {
              const n = i + 1;
              const k = stepKey(i);
              const keys = keysOf(s, i);
              const blocked = blockedBy(i);
              const on = picked(s, i).length > 0;
              const state = stepState(s, i);
              const head = headline(s, i);
              const shown = open.has(i);
              const st = isGroup(s)
                ? editable || !on
                  ? null
                  : fill(t(`plan.done.${s.kind}`), { done: keys.filter((x) => outcomes.get(x)?.status === "done").length, n: picked(s, i).length })
                : (!editable && selected.has(k)) || (editable && locked(k))
                  ? statusText(outcomes.get(k), reloaded) ?? (phase === "running" ? t("plan.status.pending") : null)
                  : null;
              // A failure is told under the step (in the error colour); other outcomes to the right.
              const bad = !isGroup(s) && isBad(outcomes.get(k)) && st;
              return (
                <li key={i} className={`plan-step${editable && !on ? " is-off" : ""}`} data-state={state}>
                  <span className="plan-num" aria-hidden="true">
                    {state === "done" ? "✓" : state === "failed" ? "!" : state === "skipped" ? "–" : n}
                  </span>
                  <div className="plan-box">
                    <div className="plan-box-head">
                      {s.kind === "create" ? (
                        <strong>{head}</strong>
                      ) : (
                        <button
                          type="button"
                          className="plan-fold"
                          aria-expanded={shown}
                          onClick={() =>
                            setOpen((prev) => {
                              const next = new Set(prev);
                              if (!next.delete(i)) next.add(i);
                              return next;
                            })
                          }
                        >
                          <strong>{head}</strong>
                        </button>
                      )}
                      {editable ? (
                        <label className="plan-include">
                          <input
                            type="checkbox"
                            aria-label={fill(t("plan.pickStep"), { n, desc: head })}
                            checked={on}
                            disabled={blocked !== undefined || keys.every(locked)}
                            onChange={(e) => (isGroup(s) ? toggleKeys(keys, e.currentTarget.checked) : toggleStep(i, e.currentTarget.checked))}
                          />
                          {t("plan.include")}
                        </label>
                      ) : null}
                      {st && !bad ? <span className="plan-status">{st}</span> : null}
                    </div>
                    {body(s, i)}
                    {editable && blocked !== undefined ? <p className="proposal-tone plan-note">{fill(t("plan.dependsOn"), { n: blocked + 1 })}</p> : null}
                    {bad ? <p className="plan-status is-bad">{st}</p> : null}
                    {shown ? <div className="plan-detail">{details(s, i, blocked !== undefined)}</div> : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        <div className="plan-foot">
          {phase === "running" ? (
            <div className="plan-bar" role="progressbar" aria-label={t("plan.eyebrow.running")} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(finished, total)}>
              <div style={{ width: `${total ? (100 * Math.min(finished, total)) / total : 0}%` }} />
            </div>
          ) : null}
          {/* Always mounted, so screen readers announce the progress and the outcome when the text changes. */}
          <p role="status">
            {phase === "running"
              ? fill(t("plan.progress"), { done: Math.min(finished, total), total })
              : phase === "finished"
                ? fill(t("plan.summary"), counts) + reason
                : ""}
          </p>
          {phase === "review" && !frozen ? (
            <>
              {table ? null : <p className="plan-order">{order}</p>}
              <div className="btn-row">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={writes === 0}
                  onClick={() => (writes > PLAN_CONFIRM_OVER ? setPhase("confirm") : void run())}
                >
                  {t("plan.run")}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setPhase("rejected");
                    persist({ phase: "rejected" });
                    onReject?.();
                  }}
                >
                  {t("plan.reject")}
                </button>
              </div>
            </>
          ) : null}
          {phase === "confirm" && !frozen ? (
            // Inline (not a modal), in the warning style.
            <div className="plan-confirm">
              <p>{fill(t("plan.confirm"), { n: table ? items : writes })}</p>
              <div className="btn-row">
                <button type="button" className="btn-ghost" onClick={() => setPhase("review")}>
                  {t("plan.confirmCancel")}
                </button>
                <button type="button" className="btn-primary" onClick={() => void run()}>
                  {t("plan.confirmRun")}
                </button>
              </div>
            </div>
          ) : null}
          {phase === "running" && !frozen ? (
            <div className="btn-row">
              <p className="plan-order">{t("plan.keepOpen")}</p>
              <button type="button" className="btn-ghost" onClick={() => ctrl.current?.abort()}>
                {t("plan.stop")}
              </button>
            </div>
          ) : null}
          {phase === "finished" ? (
            <>
              {created.length > 0 ? (
                <p className="plan-created">
                  {t("plan.created")}
                  {created.map((id, j) => {
                    return (
                      <span key={id}>
                        {j > 0 ? ", " : ""}
                        {itemLink(`#${id}`, workItemUrl?.(id))}
                      </span>
                    );
                  })}
                </p>
              ) : null}
              {retry.size > 0 && !frozen ? (
                <button type="button" className="btn-ghost" onClick={() => reapprove(retry)}>
                  {t("plan.retry")}
                </button>
              ) : null}
            </>
          ) : null}
          {reloaded && !frozen && remaining.length > 0 ? (
            <button type="button" className="btn-ghost" onClick={() => reapprove(new Set(remaining))}>
              {t("plan.runRemaining")}
            </button>
          ) : null}
        </div>
      </div>
    </ProposalMessage>
  );
}

export default PlanProposalCard;
