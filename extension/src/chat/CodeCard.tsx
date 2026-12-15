import { useState } from "preact/hooks";
import type { ReactNode } from "react";
import type { WorkItemRef, WorkItemTypeAppearance } from "@boardmate/shared";
import {
  checkCodeCard,
  type CodeCard,
  type CodeDiff,
  type CodeExcerpt,
  type CodeHit,
  type CodeLine,
  type PrDetail,
  type PrSummary,
  type WorkItemListRow,
} from "@boardmate/shared/src/code";
import { fill, t, type CodeStringKey } from "../i18n/en-code";
import { highlight } from "./highlight";
import { safeIcon } from "./WorkItemChip";
import { FILLER, words } from "./list-dedupe";
import type { RefListEntry } from "./markdown";
import "./code-card.css";

// The code cards in the chat (phase 4). Built from
// the tools' data; everything is shown as text or the engine's links (checkCodeCard only accepts
// http(s)), never as HTML.

export interface CodeCardProps {
  raw: unknown;
  workItemUrl?: (id: number) => string;
  renderRef: (id: number, key: string) => ReactNode;
  /** The project's type appearance (the work item list's type icon and state color). Decoration only. */
  types?: ReadonlyMap<string, WorkItemTypeAppearance>;
}

/** The first files in the PR card; the rest behind "Show all". */
const FIRST_FILES = 10;
const DAY = 86_400_000;

function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

function relative(iso: string): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const days = Math.floor((Date.now() - at) / DAY);
  if (days <= 0) return t("code.today");
  if (days === 1) return t("code.yesterday");
  if (days < 30) return fill(t("code.daysAgo"), { n: days });
  return new Date(at).toLocaleDateString();
}

/** The status pill: the user's review state, otherwise the PR's status. */
function Pill({ pr }: { pr: PrSummary }) {
  const key: CodeStringKey = pr.pill
    ? `code.pill.${pr.pill}`
    : pr.state === "active"
      ? pr.isDraft
        ? "code.state.draft"
        : "code.state.active"
      : `code.state.${pr.state}`;
  const tone = pr.pill === "waiting-on-you" || pr.pill === "waiting-on-team" ? "wait" : pr.pill === "approved-by-you" || pr.state === "completed" ? "done" : pr.pill === "rejected-by-you" ? "bad" : undefined;
  return (
    <span className="code-pill" data-tone={tone}>
      {t(key)}
    </span>
  );
}

function prMeta(pr: PrSummary): string {
  return [pr.repo, `${pr.sourceBranch} → ${pr.targetBranch}`, pr.author, relative(pr.closed ?? pr.created)].filter(Boolean).join(" · ");
}

function PrList({ card }: { card: Extract<CodeCard, { kind: "pr-list" }> }) {
  return (
    <section className="code-card" data-key={card.key} aria-label={card.heading}>
      <header className="code-card-head">
        <span>{fill(t("code.prs"), { heading: card.heading, n: card.total })}</span>
      </header>
      {card.prs.map((pr) => (
        <div key={pr.id} className="code-pr-row">
          <div className="code-pr-main">
            <Ext href={pr.url}>{`!${pr.id} ${pr.title}`}</Ext>
            <div className="code-meta">{prMeta(pr)}</div>
          </div>
          <Pill pr={pr} />
        </div>
      ))}
    </section>
  );
}

type WiListCard = Extract<CodeCard, { kind: "wi-list" }>;
/** The list card's first rows; the rest the tool fetched behind "Show all". */
const FIRST_ROWS = 10;

/** The list card's count: "1 work item", "40 work items", or "25+ work items" when the tool knows there are more. */
function listCount(card: WiListCard): string {
  const n = Math.max(card.total, card.items.length);
  return fill(t(card.more ? "code.wiMany" : n === 1 ? "code.wiOne" : "code.wiAll"), { n });
}

// The state color comes from the network: only #rrggbb ends up in style.
const HEX = /^#[0-9a-fA-F]{6}$/;

/** A row: type icon, #id and the full title as one link (CSS clamps the title to two lines), an optional note, the state
 * with its dot and the assignee. The type is the icon's name; without an icon it shows as text. */
function WiRow({ row, href, look, note }: { row: WorkItemListRow; href?: string; look?: WorkItemTypeAppearance; note?: string }) {
  const color = look?.states?.[row.state];
  const icon = safeIcon(look?.iconDataUri);
  const label = (
    <>
      <span className="code-wi-id">{`#${row.id}`}</span> <span className="code-wi-title">{row.title}</span>
    </>
  );
  return (
    <li className="code-wi-row">
      {icon ? (
        <img src={icon} alt={row.type} title={row.type} width={16} height={16} />
      ) : (
        <span className="code-wi-type" title={row.type}>
          <span className="sr-only">{row.type}</span>
        </span>
      )}
      <span className="code-wi-main">
        {href ? (
          <a className="code-wi-label" href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>
        ) : (
          <span className="code-wi-label">{label}</span>
        )}
        {note && <span className="code-wi-note">{note}</span>}
      </span>
      <span className="code-wi-state">
        {typeof color === "string" && HEX.test(color) && <span className="code-wi-dot" style={{ background: color }} aria-hidden="true" />}
        {row.state}
      </span>
      {row.assignedTo && <span className="code-wi-who">{row.assignedTo}</span>}
    </li>
  );
}

function WiList({
  card,
  workItemUrl,
  types,
  notes,
}: { card: WiListCard; notes?: ReadonlyMap<number, string> } & Pick<CodeCardProps, "workItemUrl" | "types">) {
  const [all, setAll] = useState(false);
  const count = listCount(card);
  const rows = all ? card.items : card.items.slice(0, FIRST_ROWS);
  const total = card.more ? `${card.total}+` : card.total;
  return (
    <section className="code-card wi-list" data-key={card.key} aria-label={card.heading ?? count}>
      <header className="code-card-head">
        <span>{card.heading ? `${card.heading} · ${count}` : count}</span>
        {(rows.length < card.total || card.more) && <span className="code-meta">{fill(t("code.wiShowing"), { n: rows.length, total })}</span>}
        {rows.length < card.items.length && (
          <button type="button" className="btn-ghost code-more" onClick={() => setAll(true)}>
            {fill(t("code.wiShowAll"), { n: card.items.length })}
          </button>
        )}
      </header>
      <ul className="wi-list-rows">
        {rows.map((row) => (
          <WiRow key={row.id} row={row} href={workItemUrl?.(row.id)} look={types?.get(row.type)} note={notes?.get(row.id)} />
        ))}
      </ul>
    </section>
  );
}

const VOTES: Record<number, CodeStringKey> = {
  10: "code.vote.10",
  5: "code.vote.5",
  0: "code.vote.0",
  [-5]: "code.vote.-5",
  [-10]: "code.vote.-10",
};
const voteText = (vote: number): string => t(VOTES[vote] ?? "code.vote.0");

function Pr({ pr, cardKey, renderRef }: { pr: PrDetail; cardKey: string; renderRef: CodeCardProps["renderRef"] }) {
  const [allFiles, setAllFiles] = useState(false);
  const files = allFiles ? pr.files : pr.files.slice(0, FIRST_FILES);
  return (
    <section className="code-card" data-key={cardKey} aria-label={`!${pr.id} ${pr.title}`}>
      <header className="code-card-head">
        <span>
          <Ext href={pr.url}>{`!${pr.id} ${pr.title}`}</Ext>
          <div className="code-meta">{prMeta(pr)}</div>
        </span>
        <Pill pr={pr} />
        <Ext href={pr.url}>{t("code.open")}</Ext>
      </header>
      <div className="code-card-body">
        <div className="code-grid">
          <div>
            <h4>{t("code.reviewers")}</h4>
            {pr.reviewers.map((r, i) => (
              <div key={i} className="code-reviewer">
                <span>
                  {r.name}
                  {r.required && ` ${t("code.required")}`}
                </span>
                <span>{voteText(r.vote)}</span>
              </div>
            ))}
          </div>
          <div>
            <h4>{t("code.workItems")}</h4>
            <div className="code-chips">{pr.workItems.length > 0 ? pr.workItems.map((id) => renderRef(id, `wi${id}`)) : t("code.noWorkItems")}</div>
            <h4>{t("code.threads")}</h4>
            <div>{fill(t("code.threadCount"), { open: pr.threads.open, resolved: pr.threads.resolved })}</div>
          </div>
        </div>
        <div className="code-files">
          <h4>{fill(t("code.files"), { n: pr.filesTotal })}</h4>
          {files.map((f) => (
            <div key={f.path} className="code-file-row">
              <span>{f.path}</span>
              <span className="code-meta">{f.change === "rename" ? fill(t("code.renamedFrom"), { path: f.originalPath ?? "" }) : t(`code.change.${f.change}`)}</span>
            </div>
          ))}
          {!allFiles && pr.files.length > FIRST_FILES && (
            <button type="button" className="btn-ghost code-more" onClick={() => setAllFiles(true)}>
              {fill(t("code.moreFiles"), { n: pr.files.length })}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/** The language from the file extension (highlight recognizes ts, cs, py, sql, yaml, ps1 and others). */
function langOf(path: string): string {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function Code({ text, lang }: { text: string; lang: string }) {
  return (
    <span className="code-text">
      {highlight(text, lang).map((tk, i) => (
        <span key={i} className={`tok-${tk.kind}`}>
          {tk.text}
        </span>
      ))}
    </span>
  );
}

function Lines({ lines, lang }: { lines: CodeLine[]; lang: string }) {
  return (
    <pre className="code-block">
      {lines.map((l) => (
        <div key={l.n} className={`code-line${l.hit ? " is-hit" : ""}`} aria-label={l.hit ? fill(t("code.hit"), { n: l.n }) : undefined}>
          <span className="code-ln">{l.n}</span>
          <Code text={l.text} lang={lang} />
        </div>
      ))}
    </pre>
  );
}

function Hits({ card }: { card: Extract<CodeCard, { kind: "code-hits" }> }) {
  return (
    <section className="code-card" data-key={card.key} aria-label={card.query}>
      <header className="code-card-head">
        <span>{fill(t("code.hits"), { n: card.hits.length, total: card.total })}</span>
      </header>
      {card.hits.map((h: CodeHit) => (
        <div key={`${h.repo}${h.path}`} className="code-hit">
          <div className="code-hit-head">
            <Ext href={h.url}>{h.path}</Ext>
            <span className="code-meta">{`${h.repo} · ${h.branch}`}</span>
          </div>
          {h.lines.length > 0 && <Lines lines={h.lines} lang={langOf(h.path)} />}
        </div>
      ))}
      {card.hits[0] && (
        <div className="code-foot">
          <Ext href={card.hits[0].url}>{t("code.allHits")}</Ext>
        </div>
      )}
    </section>
  );
}

function File({ file, cardKey }: { file: CodeExcerpt; cardKey: string }) {
  return (
    <section className="code-card" data-key={cardKey} aria-label={file.path}>
      <header className="code-card-head">
        <span>{file.path}</span>
        <span className="code-meta">{fill(t("code.lines"), { from: file.from, to: file.to, total: file.total })}</span>
        <Ext href={file.url}>{t("code.open")}</Ext>
      </header>
      <Lines lines={file.lines} lang={langOf(file.path)} />
      {file.truncated && <p className="code-note code-foot">{t("code.truncated")}</p>}
    </section>
  );
}

function Diff({ diff, cardKey }: { diff: CodeDiff; cardKey: string }) {
  const lang = langOf(diff.path);
  return (
    <section className="code-card" data-key={cardKey} aria-label={diff.path}>
      <header className="code-card-head">
        <span>{diff.originalPath ? `${diff.originalPath} → ${diff.path}` : diff.path}</span>
        <span className="code-meta">{`+${diff.added} −${diff.removed}`}</span>
        <Ext href={diff.url}>{t("code.open")}</Ext>
      </header>
      <pre className="code-block">
        {diff.hunks.map((h, hi) => (
          <div key={hi}>
            <div className="code-hunk">{h.header}</div>
            {h.lines.map((l, li) => (
              <div key={li} className={`code-line${l.kind === "add" ? " is-add" : l.kind === "del" ? " is-del" : ""}`}>
                <span className="code-ln">{l.kind === "add" ? l.new : l.old}</span>
                <span className="code-sign">{l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}</span>
                <Code text={l.text} lang={lang} />
              </div>
            ))}
          </div>
        ))}
      </pre>
      {diff.truncated && <p className="code-note code-foot">{t("code.diffTruncated")}</p>}
    </section>
  );
}

/** The code card (lazy chunk): checks the card first; invalid → nothing. */
export function CheckedCodeCard({ raw, renderRef, workItemUrl, types }: CodeCardProps): ReactNode {
  const card = checkCodeCard(raw);
  if (!card) return null;
  switch (card.kind) {
    case "pr-list":
      return <PrList card={card} />;
    case "pr":
      return <Pr pr={card.pr} cardKey={card.key} renderRef={renderRef} />;
    case "code-hits":
      return <Hits card={card} />;
    case "code-file":
      return <File file={card.file} cardKey={card.key} />;
    case "code-diff":
      return <Diff diff={card.diff} cardKey={card.key} />;
    case "wi-list":
      return <WiList card={card} workItemUrl={workItemUrl} types={types} />;
  }
}

const CARD_LINE = /^\s*\[card:(k[0-9a-z]{6})\]\s*$/gm;

/** The question's cards that the answer didn't place with a marker, in arrival order (shown after the answer). A work item list
 * without a marker was a lookup for the answer and isn't shown. */
export function UnplacedCodeCards({
  cards,
  anchor,
  text,
  ...rest
}: Omit<CodeCardProps, "raw"> & { cards: ReadonlyMap<string, { at: number; raw: unknown }>; anchor: number; text: string }): ReactNode {
  const placed = new Set([...text.matchAll(CARD_LINE)].map((m) => m[1]));
  return [...cards]
    .filter(([key, c]) => c.at === anchor && !placed.has(key) && (c.raw as { kind?: unknown }).kind !== "wi-list")
    .map(([key, c]) => <CheckedCodeCard key={key} raw={c.raw} {...rest} />);
}

/** A note after the reference: at most this long, otherwise the list stays bullets. */
const MAX_NOTE = 80;
/** The note's separator after "#id": a colon or a dash (also "·" and "|"); captured so the note keeps its own. */
const SEP = /(\s*(?:[:·|–—]|\s-\s)\s*)/u;

/**
 * The note of a list item "#id <rest>": "" when the rest only repeats the row's fields ("— Earn points (New)"), the text after
 * a dash or colon otherwise ("— waiting on design"), or null when the item isn't a reference with a short note (prose
 * glued after the id, another #id, a long note): then the list stays bullets.
 */
function noteOf(rest: string, row: WorkItemListRow): string | null {
  const plain = rest.replace(/\*|__|`/g, "").trim();
  if (/#\d/.test(plain)) return null;
  const allowed = new Set([...FILLER, ...words(`${row.title} ${row.type} ${row.state} ${row.assignedTo ?? ""}`)]);
  // Text and separators alternate (even indexes are text); leading parts that only repeat the row are dropped.
  const parts = ` ${plain}`.split(SEP);
  let i = 0;
  while (i < parts.length && words(parts[i]).every((w) => allowed.has(w))) i += 2;
  if (i >= parts.length) return "";
  // Text right after the id (no separator before it) is prose, not a note.
  if (i === 0) return null;
  const note = parts.slice(i).join("").trim();
  return note.length > MAX_NOTE ? null : note;
}

/** The question's list cards: placed with a marker in the answer, or sent without one. */
function listCards(cards: ReadonlyMap<string, { at: number; raw: unknown }>, anchor: number | undefined, text: string) {
  const placed: WiListCard[] = [];
  const other: WiListCard[] = [];
  for (const [key, c] of cards) {
    const card = c.at === anchor ? checkCodeCard(c.raw) : null;
    if (card?.kind === "wi-list") (text.includes(`[card:${key}]`) ? placed : other).push(card);
  }
  return { placed, other };
}

export interface RefListCardProps extends Omit<CodeCardProps, "raw" | "renderRef"> {
  entries: RefListEntry[];
  refs: ReadonlyMap<number, WorkItemRef>;
  /** The conversation's code cards and the question's time (their `at`). */
  cards: ReadonlyMap<string, { at: number; raw: unknown }>;
  anchor?: number;
  /** The answer's text: which list cards it already shows with a marker. */
  text: string;
  /** The list as bullets: shown when the list can't be a card. */
  fallback: ReactNode;
}

/**
 * A markdown list in which every item is only a work item reference (markdown.tsx renderRefList) as the list card,
 * deterministically and without extra reads: the rows come from the question's list card sent by the server (it also knows
 * the assignee), otherwise from the refs the tools returned. Every work item must be known with a title; an item may
 * have a short note after a dash or colon (shown under the title). When the answer already shows a list card with these
 * work items the bullets stay (no second card).
 */
export function RefListCard({ entries, refs, cards, anchor, text, fallback, workItemUrl, types }: RefListCardProps): ReactNode {
  const ids = entries.map((e) => e.id);
  const { placed, other } = listCards(cards, anchor, text);
  const has = (card: WiListCard, id: number) => card.items.some((r) => r.id === id);
  if (placed.some((card) => ids.every((id) => has(card, id)))) return fallback;
  const notes = new Map<number, string>();
  const items: WorkItemListRow[] = [];
  for (const e of entries) {
    const ref = refs.get(e.id);
    const row = other.flatMap((card) => card.items).find((r) => r.id === e.id) ?? (ref?.title.trim() ? ref : undefined);
    const note = row ? noteOf(e.rest, row) : null;
    if (!row || note === null) return fallback;
    if (note) notes.set(e.id, note);
    items.push(row);
  }
  // The same work items as a card the server sent: its heading and count.
  const same = other.find((card) => card.items.length === items.length && ids.every((id) => has(card, id)));
  const card: WiListCard = same ? { ...same, items } : { kind: "wi-list", key: "", total: items.length, items };
  return <WiList card={card} workItemUrl={workItemUrl} types={types} notes={notes} />;
}
