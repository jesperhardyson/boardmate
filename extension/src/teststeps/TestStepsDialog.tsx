import "./teststeps.css";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { TestStepsResponse } from "@boardmate/shared/src/dto";
import { clean, parseSteps, serializeSteps, type StepItem } from "@boardmate/shared/src/test-steps";
import { applyChoices, stepRows, type StepRow, type StepRowStatus } from "@boardmate/shared/src/test-steps-diff";
import { BoardmateMark } from "../ui/BoardmateMark";
import { SectionSkeleton } from "../ui/SectionSkeleton";
import { fill, t, type TestStepsKey } from "../i18n/en-teststeps";
import type { TestStepsClose } from "./config";

// Write or improve a Test Case's steps (boards 18–19). The suggestion comes from the engine; the dialog writes the
// chosen steps itself with the user's token: the steps and the revision are read again, and nothing is written when
// the revision changed since the suggestion or the steps can't be read. Every text renders as text.

export interface TestStepsDeps {
  /** The suggestion; `signal` aborts when the dialog closes or asks again, which stops its reads and the AI call. */
  suggest: (signal: AbortSignal) => Promise<TestStepsResponse>;
  /** The Steps field's live value and the work item's revision. */
  read: () => Promise<{ value: string; rev: number }>;
  /** Writes Steps with a test on `rev`; the new revision, or null when the response can't be read. */
  write: (xml: string, rev: number) => Promise<number | null>;
}

export interface TestStepsDialogProps {
  workItemId: number;
  fromForm?: boolean;
  /** Opened from a form with unsaved changes: ask to save first (a REST write would collide with the form's save). */
  unsaved?: boolean;
  deps: TestStepsDeps;
  close: (result?: TestStepsClose) => void;
  /** Not a test case: opens Break down on the work item, which makes test cases with steps (the menu item is on every type). */
  onBreakDown?: () => void;
}

type Draft = { action: string; expected: string; on: boolean };
type Filter = "all" | "changed" | "added" | "same";
type Done = { text: string; prev: string; rev: number | null };

const TAGS: Record<StepRowStatus, TestStepsKey> = { same: "ts.tagSame", changed: "ts.tagChanged", added: "ts.tagAdded", shared: "ts.tagShared" };
const plural = (n: number, one: TestStepsKey, many: TestStepsKey) => (n === 1 ? t(one) : fill(t(many), { n }));

/** A text with its @parameters as chips (text nodes only). */
function Params({ text }: { text: string }) {
  return (
    <>
      {text.split(/((?<![\w.@])@[A-Za-z_][A-Za-z0-9_]*)/).map((part, i) =>
        i % 2 ? (
          <span key={i} className="ts-par">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function TestStepsDialog({ workItemId, fromForm, unsaved, deps, close, onBreakDown }: TestStepsDialogProps) {
  const [data, setData] = useState<TestStepsResponse | null>(null);
  // final: nothing to run again. breakDown: not a test case, so Break down is offered instead.
  const [failure, setFailure] = useState<{ message: string; final: boolean; breakDown?: boolean } | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [rejected, setRejected] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState<Filter>("all");
  const [rev, setRev] = useState(0);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const written = useRef(false);
  const suggesting = useRef<AbortController | null>(null);
  const finish = () => {
    suggesting.current?.abort();
    close(written.current ? "written" : undefined);
  };

  function run() {
    if (unsaved) {
      // A final notice like "not a test case": nothing is suggested or written.
      setFailure({ message: t("ts.unsaved"), final: true });
      return;
    }
    setData(null);
    setFailure(null);
    setNote(null);
    setDone(null);
    suggesting.current?.abort();
    const ac = new AbortController();
    suggesting.current = ac;
    deps.suggest(ac.signal).then(
      (d) => {
        if (ac.signal.aborted) return;
        setData(d);
        setRev(d.rev);
        setDrafts(d.suggested.flatMap((s) => (s.kind === "step" ? [{ action: s.action, expected: s.expected, on: true }] : [])));
        setRejected(new Set());
        setFilter("all");
      },
      (e: unknown) => {
        if (ac.signal.aborted) return;
        const code = (e as { code?: unknown })?.code;
        const notTestCase = code === "not-a-test-case";
        const message = notTestCase ? t("ts.notTestCase") : code === "steps-unreadable" ? t("ts.unreadable") : e instanceof Error ? e.message : String(e);
        setFailure({ message, final: notTestCase, breakDown: notTestCase });
      },
    );
  }
  useEffect(() => {
    run();
    return () => suggesting.current?.abort();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  const rows = useMemo<StepRow[]>(() => (data && data.mode === "improve" ? stepRows(data.base, data.suggested) : []), [data]);
  const write = data?.mode === "write";
  const count = write
    ? drafts.filter((d) => d.on && clean(d.action)).length
    : rows.filter((r, i) => (r.status === "changed" || r.status === "added") && !rejected.has(i)).length;

  async function use() {
    if (!data) return;
    setBusy(true);
    setNote(null);
    try {
      const fresh = await deps.read();
      if (fresh.rev !== rev) return setNote({ text: t("ts.changed"), error: true });
      const base = parseSteps(fresh.value);
      if (!base) return setNote({ text: t("ts.unreadable"), error: true });
      const items: StepItem[] = write
        ? drafts.filter((d) => d.on && clean(d.action)).map((d) => ({ kind: "step", id: 0, action: d.action, expected: d.expected }))
        : applyChoices(base, data.suggested, rejected);
      const newRev = await deps.write(serializeSteps(base, items), fresh.rev);
      written.current = true;
      setDone({ text: write ? plural(count, "ts.addedOne", "ts.addedMany") : t("ts.updated"), prev: fresh.value, rev: newRev });
    } catch (e) {
      setNote({ text: fill(t("ts.writeFailed"), { error: e instanceof Error ? e.message : String(e) }), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!done) return;
    setBusy(true);
    try {
      if (done.rev === null) throw new Error("unknown revision");
      const back = await deps.write(done.prev, done.rev);
      setRev(back ?? -1);
      setDone(null);
      setNote({ text: t("ts.undone"), error: false });
    } catch {
      setNote({ text: t("ts.undoFailed"), error: true });
    } finally {
      setBusy(false);
    }
  }

  if (failure) {
    return (
      <section className="ts">
        <p className="chat-error ts-error" role="alert">
          {failure.message}
        </p>
        {failure.breakDown && onBreakDown && (
          <div className="ts-foot">
            <div className="btn-row">
              <button type="button" className="btn-primary" onClick={onBreakDown}>
                {t("ts.openBreakDown")}
              </button>
            </div>
          </div>
        )}
        {!failure.final && (
          <div className="ts-foot">
            <div className="btn-row">
              <button type="button" className="btn-ghost" onClick={run}>
                {t("ts.again")}
              </button>
              <button type="button" className="btn-ghost" onClick={finish}>
                {t("ts.cancel")}
              </button>
            </div>
          </div>
        )}
      </section>
    );
  }
  if (!data) {
    return (
      <section className="ts ts-loading">
        <SectionSkeleton label={t("ts.loading")} />
      </section>
    );
  }

  const today = data.base.items.length;
  const sub = write ? fill(t("ts.sub"), { id: workItemId, title: data.title }) : fill(t("ts.subToday"), { id: workItemId, title: data.title, n: today });
  const sharedTitle = new Map(data.basis.shared.map((s) => [s.id, s.title]));
  const counts = { changed: 0, added: 0, same: 0 } as Record<StepRowStatus, number>;
  for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;
  let n = 0;

  return (
    <section className="ts" aria-label={t(write ? "ts.titleWrite" : "ts.titleImprove")}>
      <div className="ts-head">
        <BoardmateMark />
        <div>
          <h2 className="ts-title">{t(write ? "ts.titleWrite" : "ts.titleImprove")}</h2>
          <p className="ts-sub">{sub}</p>
        </div>
      </div>
      <div className="ts-basis">
        <span>{t("ts.basedOn")}</span>
        <span className="ts-chip">{fill(t("ts.basisSelf"), { id: workItemId })}</span>
        {data.basis.requirements.map((r) => (
          <span key={r.id} className="ts-chip">
            {fill(t("ts.basisReq"), { id: r.id, title: r.title }) +
              (r.criteria ? (r.criteria === 1 ? t("ts.basisCriterion") : fill(t("ts.basisCriteria"), { n: r.criteria })) : "")}
          </span>
        ))}
        {data.basis.siblings > 0 && <span className="ts-chip">{plural(data.basis.siblings, "ts.basisSibling", "ts.basisSiblings")}</span>}
        {data.basis.shared.map((s) => (
          <span key={s.id} className="ts-chip">
            {fill(t("ts.basisShared"), { id: s.id, title: s.title })}
          </span>
        ))}
      </div>
      {!write && (
        <div className="ts-filters">
          <span>{t("ts.show")}</span>
          {(
            [
              ["all", fill(t("ts.filterAll"), { n: rows.length })],
              ["changed", fill(t("ts.filterChanged"), { n: counts.changed })],
              ["added", fill(t("ts.filterAdded"), { n: counts.added })],
              ["same", fill(t("ts.filterSame"), { n: counts.same })],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button key={id} type="button" className="ts-pill" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="ts-body">
        {write && (
          <div className="ts-label-row">
            <span className="ts-label">{t("ts.writeLabel")}</span>
            <span className="ts-help">{t("ts.writeHelp")}</span>
          </div>
        )}
        <table className="ts-table">
          <thead>
            <tr>
              <th className="ts-narrow" />
              <th className="ts-narrow">{t("ts.colStep")}</th>
              <th>{t("ts.colAction")}</th>
              <th>{t("ts.colExpected")}</th>
              {!write && <th className="ts-tag-col">{t("ts.colChange")}</th>}
            </tr>
          </thead>
          <tbody>
            {write
              ? drafts.map((d, i) => {
                  const edit = (patch: Partial<Draft>) => setDrafts(drafts.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                  return (
                    <tr key={i} className={d.on ? "" : "is-off"}>
                      <td>
                        <input type="checkbox" checked={d.on} aria-label={fill(t("ts.include"), { n: i + 1 })} onChange={() => edit({ on: !d.on })} />
                      </td>
                      <td className="ts-num">{i + 1}</td>
                      <td>
                        <textarea
                          className="ts-cell"
                          rows={2}
                          value={d.action}
                          aria-label={fill(t("ts.editAction"), { n: i + 1 })}
                          onInput={(e) => edit({ action: (e.target as HTMLTextAreaElement).value })}
                        />
                      </td>
                      <td>
                        <textarea
                          className="ts-cell"
                          rows={2}
                          value={d.expected}
                          placeholder={t("ts.actionOnly")}
                          aria-label={fill(t("ts.editExpected"), { n: i + 1 })}
                          onInput={(e) => edit({ expected: (e.target as HTMLTextAreaElement).value })}
                        />
                      </td>
                    </tr>
                  );
                })
              : rows.map((r, i) => {
                  const choosable = r.status === "changed" || r.status === "added";
                  const on = !rejected.has(i);
                  const dropped = r.status === "added" && !on;
                  const num = dropped ? "–" : String(++n);
                  if (filter !== "all" && filter !== r.status) return null;
                  const item = r.item;
                  const step = item.kind === "step" ? item : null;
                  const old = r.old;
                  const shown = r.status === "changed" && !on && old ? old : step;
                  const toggle = () => {
                    const next = new Set(rejected);
                    if (on) next.add(i);
                    else next.delete(i);
                    setRejected(next);
                  };
                  return (
                    <tr key={i} className={`ts-${r.status}${choosable && !on ? " is-off" : ""}`}>
                      <td>
                        {choosable ? (
                          <input type="checkbox" checked={on} aria-label={fill(t("ts.keep"), { n: num })} onChange={toggle} />
                        ) : r.status === "shared" ? (
                          <svg className="ts-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" role="img" aria-label={t("ts.locked")}>
                            <rect x="5" y="11" width="14" height="10" rx="2" />
                            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                          </svg>
                        ) : null}
                      </td>
                      <td className="ts-num">{num}</td>
                      {item.kind === "shared" ? (
                        <>
                          <td className="ts-shared">{fill(t("ts.sharedRow"), { id: item.ref, title: sharedTitle.get(item.ref) ?? "" })}</td>
                          <td className="ts-muted">{fill(t("ts.sharedKept"), { id: item.ref })}</td>
                        </>
                      ) : (
                        <>
                          <td>
                            {on && old && old.action !== step!.action && <del className="ts-old">{old.action}</del>}
                            <Params text={shown!.action} />
                          </td>
                          <td>
                            {on && old && old.expected !== step!.expected && <del className="ts-old">{old.expected || t("ts.none")}</del>}
                            {shown!.expected ? <Params text={shown!.expected} /> : <span className="ts-muted">{t("ts.actionOnly")}</span>}
                          </td>
                        </>
                      )}
                      <td className="ts-tag-col">
                        <span className={`ts-tag ts-tag-${r.status}`}>{t(TAGS[r.status])}</span>
                      </td>
                    </tr>
                  );
                })}
          </tbody>
        </table>
        {!write && counts.changed + counts.added === 0 && <p className="dt-hint">{t("ts.nothing")}</p>}
        <p className="ts-info">{t(write ? "ts.noteWrite" : "ts.noteImprove")}</p>
      </div>
      {note && (
        <p className={note.error ? "chat-error ts-error" : "ts-status"} role={note.error ? "alert" : "status"}>
          {note.text}
        </p>
      )}
      <div className="ts-foot">
        {done ? (
          <>
            <p className="ts-applied" role="status">
              <span aria-hidden="true">✓ </span>
              <span>{done.text}</span>
              {!fromForm && <span> {t("ts.reload")}</span>}
            </p>
            <div className="btn-row">
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => void undo()}>
                {t("ts.undo")}
              </button>
              <button type="button" className="btn-primary" onClick={finish}>
                {t("ts.done")}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="dt-hint ts-disclaimer" data-testid="ai-disclaimer">
              {t("ts.disclaimer")}
            </p>
            <div className="btn-row">
              <button type="button" className="btn-ghost" disabled={busy} onClick={run}>
                <span aria-hidden="true">↻ </span>
                {t("ts.again")}
              </button>
              <button type="button" className="btn-ghost" disabled={busy} onClick={finish}>
                {t("ts.cancel")}
              </button>
              <button type="button" className="btn-primary" disabled={busy || count === 0} onClick={() => void use()}>
                {write ? plural(count, "ts.useStep", "ts.useSteps") : plural(count, "ts.useChange", "ts.useChanges")}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
