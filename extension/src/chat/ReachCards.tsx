import { useRef, useState } from "preact/hooks";
import type { ReactNode } from "react";
import type { SseChunk } from "@boardmate/shared";
import {
  checkArtifactLinkProposal,
  checkCommentProposal,
  checkTestCasesProposal,
  checkTestSuiteProposal,
  MENTION_TOKEN,
  suiteNameError,
  type ArtifactLinkProposal,
  type CommentProposal,
  type TestCasesProposal,
  type TestSuiteProposal,
} from "@boardmate/shared/src/reach";
import { checkInsightChart, checkWikiPageProposal, type InsightChart, type WikiPageProposal } from "@boardmate/shared/src/insight";
import { fill, t } from "../i18n/en-reach";
import { addTestCasesToSuite, applyArtifactLink, createTestSuite, postComment, writeWikiPage, type ReachDeps } from "../api/reach-writer";
import { Actions, AiLabel, ProposalMessage, Rejected } from "./FieldProposalCard";
import "./insight-card.css";

// The chat's cards for comments, artifact links and test suites ("ado-reach"), wiki pages and Analytics charts
// ("ado-insight"). ONE lazy chunk with its writers, loaded only when such a card is shown; the hub and the sidebar pass it
// to ChatPanel, so no initial script carries it. Every payload from the stream is checked again here (invalid → no
// card); the model's text is only ever shown as text. A write happens only on Apply, with the user's token.

/** A reach chunk as ChatPanel keeps it: `conv` is the conversation it arrived in (traces only go back there). */
export interface ReachEntry {
  key: number;
  raw: SseChunk;
  conv: number;
}

export interface ReachCardsProps {
  entries: readonly ReachEntry[];
  renderRef: (id: number, key: string) => ReactNode;
  /** A client-generated assistant turn with the outcome — only while the entry's conversation is `conv.current`. */
  onTrace: (text: string) => void;
  conv: { readonly current: number };
  /** Phase D: the card was decided (its frame then shows the status line in place of the buttons). */
  onSettle?: (s: { status: "applied" | "discarded" | "uncertain"; ids?: number[] }) => void;
  /** True right before a write starts (the card is touched and New conversation waits), false after a failure that wrote
   * nothing (the card can be retried). */
  onRunning?: (busy: boolean) => void;
}

interface Writers {
  postComment: typeof postComment;
  applyArtifactLink: typeof applyArtifactLink;
  addTestCasesToSuite: typeof addTestCasesToSuite;
  createTestSuite: typeof createTestSuite;
  writeWikiPage: typeof writeWikiPage;
}
const WRITERS: Writers = { postComment, applyArtifactLink, addTestCasesToSuite, createTestSuite, writeWikiPage };

/** The ADO address, project and token for the writes; the address is resolved on every write (host.ts caches it). */
export interface ReachAccess {
  baseUrl: () => Promise<string | undefined>;
  projectId: string;
  getToken: () => Promise<string>;
  fetchFn?: typeof fetch;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : t("error.generic"));

type Phase = "idle" | "running" | "done" | "rejected" | "uncertain";

/** The shared frame: AI label, title, body, error, Apply/Discard; the write runs at most once at a time. */
function Card({
  head,
  children,
  apply,
  blocked,
  ids,
  settle,
  running,
}: {
  head: ReactNode;
  children?: ReactNode;
  apply: () => Promise<void>;
  blocked?: boolean;
  /** The work items the write changes (the status line's links). */
  ids?: number[];
  settle?: ReachCardsProps["onSettle"];
  running?: ReachCardsProps["onRunning"];
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  if (phase === "rejected") return <Rejected />;
  if (phase === "done") {
    return (
      <ProposalMessage>
        <div className="proposal is-done">
          <p className="proposal-done">
            <AiLabel /> ✓ {head}
          </p>
        </div>
      </ProposalMessage>
    );
  }
  const run = () => {
    if (lock.current) return;
    lock.current = true;
    setPhase("running");
    setError(null);
    running?.(true);
    apply().then(
      () => {
        setPhase("done");
        settle?.({ status: "applied", ids });
      },
      (e: unknown) => {
        setError(errorText(e));
        // A write that may have reached ADO is never offered again.
        if ((e as { uncertain?: unknown }).uncertain === true) {
          setPhase("uncertain");
          settle?.({ status: "uncertain" });
        } else {
          running?.(false);
          lock.current = false;
          setPhase("idle");
        }
      },
    );
  };
  return (
    <ProposalMessage>
      <div className="proposal" data-status={phase}>
        <div className="proposal-head">
          <h3 className="proposal-title">
            <AiLabel /> {head}
          </h3>
        </div>
        {children}
        {error && (
          <p className="chat-error" role="alert">
            {error}
          </p>
        )}
        {phase !== "uncertain" && <Actions busy={phase === "running"} blocked={blocked} onApprove={run} onReject={() => {
          setPhase("rejected");
          settle?.({ status: "discarded" });
        }} />}
      </div>
    </ProposalMessage>
  );
}

/** The comment's text with each `@[n]` as a mention chip; everything is text (never HTML). */
function CommentPreview({ p }: { p: CommentProposal }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of p.text.matchAll(MENTION_TOKEN)) {
    parts.push(p.text.slice(at, m.index));
    parts.push(
      <strong key={m.index}>@{p.mentions[Number(m[1])]?.displayName}</strong>,
    );
    at = (m.index ?? 0) + m[0].length;
  }
  parts.push(p.text.slice(at));
  return (
    <>
      <p style={{ whiteSpace: "pre-wrap" }} data-testid="reach-comment">
        {parts}
      </p>
      {p.mentions.length > 0 && <p className="proposal-tone">{t("reach.mentionNote")}</p>}
      {/(^|[^\w.])@(\p{Lu}|[\w.+-]+@)/u.test(p.text.replace(MENTION_TOKEN, "")) && <p className="chat-error">{t("reach.unlinkedAt")}</p>}
    </>
  );
}

const DIFF_CLASS: Record<string, string> = { "+": "wiki-add", "-": "wiki-del", " ": "wiki-ctx", "~": "wiki-gap" };

/** The page's change as text: one line per row, "+" added, "-" removed, "~" left out. */
function WikiDiff({ p }: { p: WikiPageProposal }) {
  return (
    <pre className="wiki-diff" data-testid="wiki-diff">
      {p.diff.map((l, i) => (
        <span key={i} className={DIFF_CLASS[l[0]]}>
          {l[0] === "~" ? t("reach.diffOmitted") : l}
          {"\n"}
        </span>
      ))}
    </pre>
  );
}

const W = 300;
const H = 120;
const PAD = { l: 34, r: 6, t: 6, b: 18 };
const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en");

/** A compact chart: one y axis (0, middle, max), thin bars or lines, a legend for two or more series, all text in
 * theme tokens (insight-card.css), and the numbers as a table on request. */
function ChartCard({ c }: { c: InsightChart }) {
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...c.series.flatMap((s) => s.values.filter((v): v is number => v !== null)));
  const n = c.labels.length;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n === 1 ? iw / 2 : (iw * (c.kind === "bar" ? i + 0.5 : i)) / (c.kind === "bar" ? n : n - 1));
  const y = (v: number) => PAD.t + ih - (ih * v) / max;
  const bw = Math.min(14, (iw / n) * 0.6) / c.series.length;
  const marks = c.series.map((s, k) =>
    c.kind === "bar" ? (
      <g key={k} data-series={k} className={`ic-s${k}`}>
        {s.values.map((v, i) => (v === null ? null : <rect key={i} x={x(i) - (bw * c.series.length) / 2 + k * bw} y={y(v)} width={bw} height={PAD.t + ih - y(v)} />))}
      </g>
    ) : (
      <path
        key={k}
        data-series={k}
        className={`ic-line ic-s${k}`}
        d={s.values.map((v, i) => (v === null ? "" : `${i === 0 || s.values[i - 1] === null ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join("")}
      />
    ),
  );
  const ticks = [0, max / 2, max];
  const shown = n <= 3 ? c.labels.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1];
  return (
    <ProposalMessage>
      <figure className="insight-chart" aria-label={c.title}>
        <figcaption className="ic-title">
          {c.title} <span className="proposal-tone">({c.unit})</span>
        </figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          {ticks.map((v) => (
            <g key={v} className="ic-axis">
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
              <text x={PAD.l - 4} y={y(v) + 3} textAnchor="end">
                {fmt(v)}
              </text>
            </g>
          ))}
          {marks}
          {shown.map((i) => (
            <text key={i} className="ic-label" x={x(i)} y={H - 4} textAnchor="middle">
              {c.labels[i]}
            </text>
          ))}
        </svg>
        {c.series.length > 1 && (
          <p className="ic-legend">
            {c.series.map((s, k) => (
              <span key={k} className={`ic-key ic-s${k}`}>
                {s.name}
              </span>
            ))}
          </p>
        )}
        <button type="button" className="btn-ghost" aria-expanded={table} onClick={() => setTable(!table)}>
          {t("reach.chartTable")}
        </button>
        {table && (
          <table className="ic-table">
            <thead>
              <tr>
                <th />
                {c.series.map((s, k) => (
                  <th key={k}>{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {c.labels.map((l, i) => (
                <tr key={i}>
                  <th>{l}</th>
                  {c.series.map((s, k) => (
                    <td key={k}>{s.values[i] === null ? "–" : fmt(s.values[i] as number)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </figure>
    </ProposalMessage>
  );
}

function SuiteCard({ p, apply, settle, running }: { p: TestSuiteProposal; apply: (name: string) => Promise<void>; settle?: ReachCardsProps["onSettle"]; running?: ReachCardsProps["onRunning"] }) {
  const [name, setName] = useState(p.name);
  const problem = suiteNameError(name);
  return (
    <Card settle={settle} running={running} head={<span>{fill(t("reach.suiteTitle"), { plan: p.planName })}</span>} apply={() => apply(name.trim())} blocked={problem !== null}>
      <p>
        <span className="proposal-tone">{t("reach.suiteParent")}</span> <span>{p.parentName}</span>
      </p>
      <label className="create-field">
        <span>{t("reach.suiteName")}</span>
        <input value={name} onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      {problem && name !== "" && <p className="chat-error">{problem}</p>}
    </Card>
  );
}

/** The cards for the given ADO access. `writers` is injectable in tests. */
export function bindReachCards(access: ReachAccess, writers: Writers = WRITERS): (props: ReachCardsProps) => ReactNode {
  const deps = async (): Promise<ReachDeps> => {
    const adoBaseUrl = await access.baseUrl();
    if (!adoBaseUrl) throw new Error(t("chat.noAdoUrl"));
    return { adoBaseUrl, projectId: access.projectId, getToken: access.getToken, fetchFn: access.fetchFn };
  };

  function ReachCard({ entry, renderRef, onTrace, conv, onSettle: settle, onRunning: running }: { entry: ReachEntry } & Omit<ReachCardsProps, "entries">) {
    const chunk = entry.raw;
    const trace = (text: string) => entry.conv === conv.current && onTrace(text);
    const [checked] = useState(() => ({
      comment: chunk.type === "comment-proposal" ? checkCommentProposal(chunk.commentProposal) : null,
      link: chunk.type === "artifact-link-proposal" ? checkArtifactLinkProposal(chunk.artifactLinkProposal) : null,
      cases: chunk.type === "test-cases-proposal" ? checkTestCasesProposal(chunk.testCasesProposal) : null,
      suite: chunk.type === "test-suite-proposal" ? checkTestSuiteProposal(chunk.testSuiteProposal) : null,
      wiki: chunk.type === "wiki-page-proposal" ? checkWikiPageProposal(chunk.wikiPageProposal) : null,
      chart: chunk.type === "analytics-chart" ? checkInsightChart(chunk.chart) : null,
    }));
    if (checked.chart) return <ChartCard c={checked.chart} />;
    if (checked.wiki) {
      const p: WikiPageProposal = checked.wiki;
      return (
        <Card
          settle={settle}
          running={running}
          head={
            <>
              <span>{t(p.mode === "create" ? "reach.wikiCreate" : p.mode === "update" ? "reach.wikiUpdate" : "reach.wikiAppend")}</span> <span>{p.path}</span>
            </>
          }
          apply={async () => {
            try {
              await writers.writeWikiPage(p, await deps());
            } catch (e) {
              if ((e as { uncertain?: unknown }).uncertain === true) trace(fill(t("reach.traceMaybeWiki"), { path: p.path }));
              throw e;
            }
            trace(fill(t("reach.traceWiki"), { path: p.path }));
          }}
        >
          <p className="proposal-tone">{fill(t("reach.wikiIn"), { wiki: p.wikiName })}</p>
          <WikiDiff p={p} />
        </Card>
      );
    }
    if (checked.comment) {
      const p: CommentProposal = checked.comment;
      return (
        <Card
          settle={settle}
          running={running}
          ids={[p.workItemId]}
          head={<><span>{t("reach.commentTitle")}</span> {renderRef(p.workItemId, "c")}</>}
          apply={async () => {
            try {
              await writers.postComment(p, await deps());
            } catch (e) {
              if ((e as { uncertain?: unknown }).uncertain === true) trace(fill(t("reach.traceMaybeCommented"), { id: p.workItemId }));
              throw e;
            }
            trace(fill(t("reach.traceCommented"), { id: p.workItemId }));
          }}
        >
          <CommentPreview p={p} />
        </Card>
      );
    }
    if (checked.link) {
      const p: ArtifactLinkProposal = checked.link;
      const add = p.action === "add";
      return (
        <Card
          settle={settle}
          running={running}
          ids={[p.workItemId]}
          head={
            <>
              <span>{t(add ? "chat.linkLabel" : "reach.unlinkTitle")}</span> {renderRef(p.workItemId, "l")} <span aria-hidden="true">→</span>{" "}
              <span>{p.label}</span>
            </>
          }
          apply={async () => {
            await writers.applyArtifactLink(p, await deps());
            trace(fill(t(add ? "reach.traceLinked" : "reach.traceUnlinked"), { id: p.workItemId, label: p.label }));
          }}
        />
      );
    }
    if (checked.cases) {
      const p: TestCasesProposal = checked.cases;
      return (
        <Card
          settle={settle}
          running={running}
          head={<span>{fill(t("reach.casesTitle"), { n: p.items.length, suite: p.suiteName })}</span>}
          apply={async () => {
            await writers.addTestCasesToSuite(p, await deps());
            trace(fill(t("reach.traceCasesAdded"), { n: p.items.length, suite: p.suiteName }));
          }}
        >
          <p className="proposal-tone">{fill(t("reach.inPlan"), { plan: p.planName })}</p>
          <ul>
            {p.items.map((i) => (
              <li key={i.id}>{renderRef(i.id, `t${i.id}`)}</li>
            ))}
          </ul>
        </Card>
      );
    }
    if (checked.suite) {
      const p: TestSuiteProposal = checked.suite;
      return (
        <SuiteCard
          p={p}
          settle={settle}
          running={running}
          apply={async (name) => {
            await writers.createTestSuite({ ...p, name }, await deps());
            trace(fill(t("reach.traceSuiteCreated"), { name, parent: p.parentName }));
          }}
        />
      );
    }
    return null;
  }

  return function ReachCards({ entries, ...rest }: ReachCardsProps) {
    return (
      <>
        {entries.map((e) => (
          <ReachCard key={e.key} entry={e} {...rest} />
        ))}
      </>
    );
  };
}
