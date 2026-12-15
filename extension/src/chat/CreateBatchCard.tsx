import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ReactNode } from "react";
import {
  checkCreateProposal,
  MAX_TITLE_LENGTH,
  type CreateProposal,
  type CreateWorkItemResponse,
  type ProjectPathsResponse,
  type WorkItemTypeAppearance,
} from "@boardmate/shared";
import { fill, t } from "../i18n/en-cards";
import { safeIcon, WorkItemChip } from "./WorkItemChip";
import { markdownTree } from "@boardmate/shared/src/markdown-html";
import { AiLabel, FormattedValue, ProposalMessage, useInvalid } from "./FieldProposalCard";
import { OptionPicker } from "./OptionPicker";
import { useLocked } from "./card-frame";
import { buildPathOptions } from "./path-options";
import { pathText } from "./ChangeTable";
import "./create-batch.css";

type PathKind = "iteration" | "area";

export interface CreateBatchCardProps {
  /** The suggestions from the stream; checked here (invalid ones are dropped, no valid ones → no card). */
  raws: unknown[];
  /** The card rejected the suggestion and shows nothing (ChatPanel then doesn't wait for it). */
  onInvalid?: () => void;
  appearanceFor: (type: string) => WorkItemTypeAppearance | undefined;
  renderRef: (id: number, key: string) => ReactNode;
  workItemUrl?: (id: number) => string;
  /** Creates ONE work item. Called only on click, at most once per successful row. */
  onCreate: (p: CreateProposal) => Promise<CreateWorkItemResponse>;
  onCreated?: (item: CreateWorkItemResponse) => void;
  /** The create may have gone through (the title that was sent). */
  onMaybeCreated?: (title: string) => void;
  /** True while the rows are being created (the card can't be released then). */
  onRunning: (running: boolean) => void;
  /** The conversation's known paths per kind. */
  knownPaths: { iteration: readonly string[]; area: readonly string[] };
  /** Usage: a run (approved/failed) or Discard all, with the number of rows. */
  onOutcome?: (outcome: "approved" | "rejected" | "failed", items: number) => void;
  /** The project's tree per kind; null = couldn't be read (free text applies). */
  loadPaths: (kind: PathKind) => Promise<ProjectPathsResponse | null>;
  /** Kept for the callers; the row's sprint and area chips are buttons that open the picker, so they aren't links. */
  renderPath?: (kind: PathKind, path: string, text: string) => ReactNode;
}

interface Row {
  proposal: CreateProposal;
  title: string;
  description: string;
  acceptance: string;
  iterationPath: string;
  areaPath: string;
  /** Description and acceptance criteria are open for editing (the title is always edited in place). */
  editing: boolean;
  /** The sprint or area picker that's open under the row's chips. */
  pick?: PathKey;
  checked: boolean;
  /** The outcome: being created right now, the created work item or the error text. */
  outcome?: "creating" | CreateWorkItemResponse | string;
}

type PathKey = "iterationPath" | "areaPath";
type Phase = "idle" | "running" | "rejected";

const PATH_FIELDS = [
  ["iterationPath", "chat.createIteration", "iteration"],
  ["areaPath", "chat.createArea", "area"],
] as const;

/** The label's icon per kind (decoration, currentColor): a calendar for sprint, a folder for area. */
const PATH_ICONS: Record<PathKind, ReactNode> = {
  iteration: (
    <svg className="batch-chip-icon" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
      <path d="M2 3.5h12V14H2zM2 7h12M5 1.5v3M11 1.5v3" />
    </svg>
  ),
  area: (
    <svg className="batch-chip-icon" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
      <path d="M1.5 3.5h5l1.5 2h6.5V13h-13z" />
    </svg>
  ),
};

/** The path's last segment ("Proj\Sprint 5" → "Sprint 5"); the root is the whole path. */
const leaf = (path: string) => pathText("", path);
/** The chip's short text: the root iteration (or none, which ADO puts in the root) is "No sprint". */
const chipText = (kind: PathKind, value: string) =>
  value || kind === "iteration" ? pathText(kind === "iteration" ? "System.IterationPath" : "", value) : t("chat.pathDefault");

function toRow(p: CreateProposal): Row {
  return {
    proposal: p,
    title: p.title,
    description: p.description ?? "",
    acceptance: p.acceptanceCriteria ?? "",
    iterationPath: p.iterationPath ?? "",
    areaPath: p.areaPath ?? "",
    editing: false,
    checked: true,
  };
}

/** Valid suggestions as rows; invalid ones are dropped (checkCreateProposal). */
const toRows = (raws: readonly unknown[]): Row[] =>
  raws.flatMap((raw) => {
    const check = checkCreateProposal(raw);
    return check.ok ? [toRow(check.proposal)] : [];
  });

const isCreated = (r: Row) => typeof r.outcome === "object";
const isFailed = (r: Row) => typeof r.outcome === "string" && r.outcome !== "creating";
const validTitle = (r: Row) => r.title.trim() !== "" && r.title.trim().length <= MAX_TITLE_LENGTH;

/** What's sent: a trimmed title; emptied fields aren't sent (ADO's default applies,
 * and a type without an AC field doesn't get AC). The engine checks the paths. */
function payloadOf(r: Row): CreateProposal {
  const p: CreateProposal = { ...r.proposal, title: r.title.trim() };
  const optional = [
    ["description", r.description],
    ["acceptanceCriteria", r.acceptance],
    ["iterationPath", r.iterationPath],
    ["areaPath", r.areaPath],
  ] as const;
  for (const [key, value] of optional) {
    const v = value.trim();
    if (v) p[key] = v;
    else delete p[key];
  }
  return p;
}

/** The one value all items share, otherwise undefined. */
const only = <T,>(values: T[]): T | undefined => (new Set(values).size === 1 ? values[0] : undefined);

const errorText = (e: unknown) => (e instanceof Error ? e.message : t("error.generic"));

/** The description's first line without markdown characters (read mode); the write turns the markdown into formatting. */
const firstLine = (text: string) =>
  markdownTree<string>(text.split("\n").find((l) => l.trim() !== "") ?? "", (_, kids) => kids.join(""), (s) => s).join("");

/**
 * The create suggestions in an answer as one card with a row per work item (variant A).
 * The title is edited in place (click it); the sprint and area chips open a picker (the project's
 * tree with free text as a fallback); "Edit details" opens description and acceptance criteria; the
 * header's "For all: Sprint" sets one sprint on every row. The model's text is only shown as text
 * and in editable fields — never as HTML.
 */
export function CreateBatchCard(props: CreateBatchCardProps) {
  const { raws, appearanceFor, renderRef, workItemUrl, knownPaths, loadPaths } = props;
  const [rows, setRows] = useState<Row[]>(() => toRows(raws));
  // The suggestions stream in one at a time: later suggestions in the same answer become new rows.
  const consumed = useRef(raws.length);
  useEffect(() => {
    if (raws.length <= consumed.current) return;
    const added = toRows(raws.slice(consumed.current));
    consumed.current = raws.length;
    if (added.length > 0) setRows((prev) => [...prev, ...added]);
  }, [raws]);
  const [paths, setPaths] = useState<Partial<Record<PathKind, ProjectPathsResponse | null>>>({});
  const [phase, setPhase] = useState<Phase>("idle");
  // The shared sprint from "For all"; null = not set. The menu is open.
  const [bulk, setBulk] = useState<string | null>(null);
  const [forAll, setForAll] = useState(false);
  // K5: the parent groups whose fold the user flipped (the first group starts expanded, the rest collapsed).
  const [flipped, setFlipped] = useState<ReadonlySet<number>>(new Set());
  // The rows that were part of a run (the counter applies to them).
  const [attempted, setAttempted] = useState<ReadonlySet<number>>(new Set());
  // The lock is set synchronously: two quick clicks don't get to see new state.
  const lock = useRef(false);
  const frozen = useLocked();
  /** Usage: the card's outcome has been sent (once per card). */
  const reported = useRef(false);
  // The latest row list, for the run (the state in a closure gets stale).
  const rowsRef = useRef<Row[]>([]);

  useEffect(() => {
    let live = true;
    for (const kind of ["iteration", "area"] as const) {
      void loadPaths(kind).then(
        (data) => live && setPaths((prev) => ({ ...prev, [kind]: data })),
        () => live && setPaths((prev) => ({ ...prev, [kind]: null })),
      );
    }
    return () => {
      live = false;
    };
  }, [loadPaths]);

  const options = useMemo(
    () => ({
      iteration: buildPathOptions("iteration", paths.iteration ?? null, knownPaths.iteration),
      area: buildPathOptions("area", paths.area ?? null, knownPaths.area),
    }),
    [paths, knownPaths],
  );

  // An opened picker (header menu or a row's chip) takes focus, so the keyboard continues there.
  const pickRef = useRef<HTMLDivElement>(null);
  const pickRow = rows.findIndex((r) => r.pick !== undefined);
  const openPick = forAll ? "all" : `${pickRow}${rows[pickRow]?.pick ?? ""}`;
  useEffect(() => {
    pickRef.current?.querySelector("input")?.focus();
  }, [openPick]);

  rowsRef.current = rows;
  useInvalid(rows.length === 0, props.onInvalid);
  if (rows.length === 0) return null;
  const multi = rows.length > 1;
  const busy = phase === "running";
  // K5: rows under different parents show as a tree, one group per parent (only when every row has a parent).
  const groups = new Map<number | undefined, number[]>();
  rows.forEach((r, i) => groups.set(r.proposal.parentId, [...(groups.get(r.proposal.parentId) ?? []), i]));
  const tree = groups.size > 1 && !groups.has(undefined);
  // The rows in the order they're shown, which is also the order they're created in.
  const order = tree ? [...groups.values()].flat() : rows.map((_, i) => i);
  const picked = order.filter((i) => (multi ? rows[i].checked : true) && !isCreated(rows[i]));

  const update = (i: number, change: Partial<Row>) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...change } : r)));
  /** Ticks (or unticks) the rows `only` (default: all) that aren't created yet. */
  const check = (on: boolean, only?: number[]) =>
    setRows((prev) => prev.map((r, j) => (isCreated(r) || (only && !only.includes(j)) ? r : { ...r, checked: on })));

  if (phase === "rejected") {
    return (
      <ProposalMessage>
        <div className="proposal create-batch is-done is-rejected">
          <p className="proposal-done proposal-tone">
            <AiLabel /> <span>{t("chat.batchRejected")}</span>
          </p>
        </div>
      </ProposalMessage>
    );
  }

  /** Creates the rows one at a time, in row order. A created row is never created again. */
  async function run(indices: number[]): Promise<void> {
    if (lock.current || indices.length === 0) return;
    lock.current = true;
    setPhase("running");
    setAttempted((prev) => new Set([...prev, ...indices]));
    props.onRunning(true);
    let failed = 0;
    let tried = 0;
    setForAll(false);
    for (const i of indices) {
      const row = rowsRef.current[i];
      if (!row || isCreated(row)) continue;
      tried++;
      const payload = payloadOf(row);
      update(i, { outcome: "creating", editing: false, pick: undefined });
      try {
        const item = await props.onCreate(payload);
        update(i, { outcome: item });
        props.onCreated?.(item);
      } catch (e) {
        failed++;
        update(i, { outcome: errorText(e) });
        // "May have been created" (MaybeCreatedError) is recognized by the flag, as in the plan card: without a static import of
        // the client it doesn't become a shared chunk (the hub's lazy budget).
        if ((e as { uncertain?: unknown } | null)?.uncertain === true) props.onMaybeCreated?.(payload.title);
      }
    }
    props.onRunning(false);
    // Usage: one outcome per card — Try again on a row isn't a new decision.
    if (!reported.current && tried > 0) {
      reported.current = true;
      props.onOutcome?.(failed > 0 ? "failed" : "approved", tried);
    }
    // Back to idle: rows that came in during the run, or that were unchecked
    // and then checked again, can be created afterwards (created rows are never counted).
    setPhase("idle");
    lock.current = false;
  }

  /** "For all: Sprint": the sprint on every row that isn't created yet. */
  function setSprintForAll(value: string): void {
    setBulk(value);
    setForAll(false);
    setRows((prev) => prev.map((r) => (isCreated(r) ? r : { ...r, iterationPath: value })));
  }

  const differs = (r: Row) => bulk !== null && r.iterationPath !== bulk;
  const created = rows.filter((r, i) => attempted.has(i) && isCreated(r));
  const done = created.length;
  const createdUnder = only(created.map((r) => r.proposal.parentId));
  // The footer's summary: "9 work items under #49 · Area: Web".
  const sumParent = only(picked.map((i) => rows[i].proposal.parentId));
  const sumArea = only(picked.map((i) => rows[i].areaPath));
  const summary =
    fill(t(sumParent === undefined ? "chat.createSum" : "chat.createSumUnder"), { n: picked.length, id: sumParent ?? "" }) +
    (sumArea ? fill(t("chat.createSumArea"), { area: leaf(sumArea) }) : "");
  /** Warning only when the tree is read and the path isn't there. */
  const missing = (kind: PathKind, value: string) => {
    const data = paths[kind];
    return value && data && !data.paths.includes(value) ? t("chat.pathMissing") : undefined;
  };

  const first = rows[0].proposal;
  const icon = (type: string) => safeIcon(appearanceFor(type)?.iconDataUri);

  /** A row's chip: opens (or closes) its picker; only one picker is open at a time. */
  const togglePick = (i: number, key: PathKey) =>
    setRows((prev) => prev.map((r, j) => ({ ...r, pick: j === i && r.pick !== key ? key : undefined })));

  /** A row: checkbox, type icon, the title in place, sprint and area chips, and the outcome. */
  const rowItem = (i: number) => {
    const r = rows[i];
    const src = icon(r.proposal.type);
    const desc = firstLine(r.description);
    const locked = busy || isCreated(r) || r.outcome === "creating";
    const pickKind: PathKind = r.pick === "areaPath" ? "area" : "iteration";
    return (
      <li key={i} className={`batch-row${r.editing ? " is-editing" : ""}`}>
        <div className="batch-row-head">
          {multi && (
            <input
              type="checkbox"
              aria-label={`${r.proposal.type} ${r.title}`}
              checked={r.checked}
              disabled={locked}
              onChange={(e) => update(i, { checked: e.currentTarget.checked })}
            />
          )}
          {src && <img src={src} alt="" width={14} height={14} />}
          <div className="batch-row-main">
            {/* The title is edited in place: a real text field that looks like text until hovered or focused. */}
            {locked ? (
              <span className="batch-row-title">{r.title}</span>
            ) : (
              <input
                className="batch-title-input"
                aria-label={`${t("chat.createTitleLabel")}, ${r.proposal.type}`}
                value={r.title}
                onInput={(e) => update(i, { title: e.currentTarget.value })}
              />
            )}
            {r.title.trim().length > MAX_TITLE_LENGTH && <p className="chat-error">{t("chat.createTitleTooLong")}</p>}
            <p className="batch-row-meta">
              <span className="proposal-tone">{r.proposal.type}</span>
              {r.proposal.parentId !== undefined && (
                <>
                  {" "}
                  <span className="proposal-tone">{t("chat.createUnder")}</span> {renderRef(r.proposal.parentId, `p${i}`)}
                </>
              )}
              {!isCreated(r) &&
                PATH_FIELDS.map(([key, label, kind]) => {
                  const value = r[key];
                  const warn = missing(kind, value);
                  const short = chipText(kind, value);
                  // The chip opens the picker; the whole path is in the title and for screen readers.
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`batch-chip${warn ? " is-missing" : ""}`}
                      title={`${t(label)}: ${value || short}`}
                      aria-expanded={r.pick === key}
                      disabled={locked}
                      onClick={() => togglePick(i, key)}
                    >
                      {PATH_ICONS[kind]}
                      {t(label)}:{" "}
                      {value && short !== value ? (
                        <>
                          <span aria-hidden="true">{short}</span>
                          <span className="sr-only">{value}</span>
                        </>
                      ) : (
                        <span>{short}</span>
                      )}
                      {warn && <span className="batch-chip-warn"> · {warn}</span>}
                    </button>
                  );
                })}
              {!isCreated(r) && differs(r) && <span className="batch-chip is-differs">{t("chat.differs")}</span>}
            </p>
            {r.pick && !locked && (
              <div className="batch-pick create-field" ref={pickRef}>
                <OptionPicker
                  label={t(pickKind === "iteration" ? "chat.createIteration" : "chat.createArea")}
                  value={r[r.pick]}
                  options={options[pickKind]}
                  allowFree
                  warning={missing(pickKind, r[r.pick])}
                  onChange={(v) => update(i, { [r.pick!]: v, pick: undefined })}
                />
              </div>
            )}
            {desc && !r.editing && <p className="batch-row-desc proposal-tone">{desc}</p>}
            {r.proposal.unusualParentType && !isCreated(r) && (
              <p className="batch-row-warn">
                {fill(t("chat.unusualHierarchy"), { type: r.proposal.type, parent: r.proposal.unusualParentType })}
              </p>
            )}
            <RowStatus row={r} href={workItemUrl} appearance={appearanceFor(r.proposal.type)} />
            {!locked && (
              <button
                type="button"
                className="btn-link batch-details"
                aria-label={`${t("chat.editDetails")}: ${r.title}`}
                aria-expanded={r.editing}
                onClick={() => update(i, { editing: !r.editing })}
              >
                {t("chat.editDetails")}
              </button>
            )}
          </div>
        </div>
        {r.editing && !locked && (
          <div className="batch-edit-fields">
            <label className="create-field">
              <span>{t("chat.createDescriptionLabel")}</span>
              <textarea rows={3} value={r.description} onInput={(e) => update(i, { description: e.currentTarget.value })} />
            </label>
            {/* Description and AC are written as formatting (markdownToHtml on create): this is how they'll look. */}
            {r.description.trim() && <FormattedValue text={r.description} count={0} />}
            {r.proposal.acceptanceCriteria !== undefined && (
              <label className="create-field">
                <span>{t("chat.createAcceptanceLabel")}</span>
                <textarea rows={3} value={r.acceptance} onInput={(e) => update(i, { acceptance: e.currentTarget.value })} />
              </label>
            )}
            {r.proposal.acceptanceCriteria !== undefined && r.acceptance.trim() && <FormattedValue text={r.acceptance} count={0} />}
          </div>
        )}
      </li>
    );
  };

  return (
    <ProposalMessage>
      <div className="proposal create-batch">
        <div className="proposal-head">
          <h3 className="proposal-title">
            <AiLabel />{" "}
            {multi ? (
              <span>{fill(t("chat.batchTitle"), { n: rows.length })}</span>
            ) : (
              <>
                <span>{t("chat.createTitle")}</span> <span>{first.type}</span>
              </>
            )}
          </h3>
          {multi && phase === "idle" && attempted.size === 0 && (
            <span className="batch-forall">
              <button type="button" className="btn-link" onClick={() => check(true)}>
                {t("chat.selectAll")}
              </button>
              <button type="button" className="btn-link" onClick={() => check(false)}>
                {t("chat.selectNone")}
              </button>
              <span className="proposal-tone">{t("chat.forAll")}</span>
              <button
                type="button"
                className="batch-chip"
                aria-label={`${t("chat.forAll")} ${t("chat.createIteration")}${bulk !== null ? `: ${chipText("iteration", bulk)}` : ""}`}
                aria-expanded={forAll}
                onClick={() => setForAll(!forAll)}
              >
                {t("chat.createIteration")}
                {bulk !== null && `: ${chipText("iteration", bulk)}`} <span aria-hidden="true">▾</span>
              </button>
            </span>
          )}
        </div>
        {forAll && (
          <div className="batch-menu create-field" ref={pickRef}>
            <OptionPicker
              label={`${t("chat.forAll")} ${t("chat.createIteration")}`}
              value={bulk}
              placeholder={t("picker.choose")}
              options={options.iteration}
              allowFree
              onChange={setSprintForAll}
            />
          </div>
        )}
        <ul className="batch-rows">
          {tree
            ? [...groups].map(([pid = 0, idx], g) => {
                // Open: the first group, unless flipped; a group with a failed row always shows it.
                const shown = (g === 0) !== flipped.has(pid) || idx.some((i) => isFailed(rows[i]));
                return (
                  <li key={`g${pid}`} className="batch-group">
                    <div className="batch-row-head">
                      <button
                        type="button"
                        className="batch-fold"
                        aria-label={fill(t("chat.groupToggle"), { id: pid })}
                        aria-expanded={shown}
                        onClick={() => setFlipped((prev) => new Set(prev.has(pid) ? [...prev].filter((x) => x !== pid) : [...prev, pid]))}
                      />
                      {/* Unticking the parent unticks its children. */}
                      <input
                        type="checkbox"
                        aria-label={fill(t("chat.groupPick"), { id: pid })}
                        checked={idx.every((i) => rows[i].checked || isCreated(rows[i]))}
                        disabled={busy || idx.every((i) => isCreated(rows[i]))}
                        onChange={(e) => check(e.currentTarget.checked, idx)}
                      />
                      {renderRef(pid, `g${pid}`)}
                      <span className="proposal-tone">{fill(t("chat.createSum"), { n: idx.length })}</span>
                    </div>
                    {shown ? <ul className="batch-rows">{idx.map(rowItem)}</ul> : null}
                  </li>
                );
              })
            : rows.map((_, i) => rowItem(i))}
        </ul>
        {attempted.size > 0 && (
          <div className="batch-bar" role="progressbar" aria-label={t("chat.creating")} aria-valuemin={0} aria-valuemax={attempted.size} aria-valuenow={done}>
            <div style={{ width: `${(100 * done) / attempted.size}%` }} />
          </div>
        )}
        {attempted.size > 0 &&
          (done === attempted.size && phase === "idle" ? (
            // Everything that was run is created: the card says so in place — with links, or as a count when there are many.
            <p className="batch-progress proposal-done proposal-outcome" role="status">
              {done > 3 ? (
                `${t("chat.created")} ${fill(t(createdUnder === undefined ? "chat.createSum" : "chat.createSumUnder"), { n: done, id: createdUnder ?? "" })}`
              ) : (
                <>
                  <span>{t("chat.created")}</span>{" "}
                  {created.map((r, k) => (
                    <span key={k}>
                      {k > 0 && (k === created.length - 1 ? ` ${t("chat.and")} ` : ", ")}
                      {renderRef((r.outcome as CreateWorkItemResponse).id, `c${k}`)}
                    </span>
                  ))}
                </>
              )}
            </p>
          ) : (
            <p className="batch-progress" role="status">
              {fill(t(busy ? "chat.creatingN" : "chat.progress"), { done, total: attempted.size })}
            </p>
          ))}
        {phase === "idle" && !frozen && (attempted.size === 0 || picked.length > 0) && (
          <div className="btn-row">
            {attempted.size === 0 && <span className="batch-hint proposal-tone">{multi ? summary : t("chat.titleHint")}</span>}
            {attempted.size === 0 && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  if (lock.current) return;
                  setPhase("rejected");
                  if (!reported.current) props.onOutcome?.("rejected", rows.length);
                  reported.current = true;
                }}
              >
                {multi ? t("chat.rejectAll") : t("chat.reject")}
              </button>
            )}
            <button
              type="button"
              className="btn-primary"
              disabled={picked.length === 0 || picked.some((i) => !validTitle(rows[i]))}
              onClick={() => void run(picked)}
            >
              {attempted.size > 0 && picked.every((i) => isFailed(rows[i]))
                ? t("chat.retryFailed")
                : multi
                  ? fill(t("chat.createN"), { n: picked.length })
                  : t("chat.create")}
            </button>
          </div>
        )}
      </div>
    </ProposalMessage>
  );
}

/** The row's outcome: Creating…, the new work item as a link, or ✗ with the error text (the footer's Retry failed runs it again). */
function RowStatus(props: {
  row: Row;
  href?: (id: number) => string;
  appearance?: WorkItemTypeAppearance;
}) {
  const { outcome } = props.row;
  if (outcome === undefined) return null;
  if (outcome === "creating") {
    return (
      <p className="batch-status chat-status" role="status">
        <span className="dt-spinner" />
        {t("chat.creating")}
      </p>
    );
  }
  if (typeof outcome === "object") {
    return (
      // The row's new work item as a link; the card's footer says "✓ Created …".
      <p className="batch-status proposal-done">
        <WorkItemChip item={outcome} href={props.href?.(outcome.id)} appearance={props.appearance} />
      </p>
    );
  }
  return (
    <p className="batch-status">
      <span className="chat-error" role="alert">
        <span aria-hidden="true">✗ </span>
        <span>{outcome}</span>
      </span>
    </p>
  );
}

export default CreateBatchCard;
