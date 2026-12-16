// Code and pull requests: the cards in the chat.
// The cards are built by the engine from ADO's responses and validated here both when they are received and when
// they are read from storage; the client only shows them as text and known links. The settings
// live in code-settings.ts (a small module for the settings page's and the hub's initial scripts).
export * from "./code-settings";

export type PrState = "active" | "completed" | "abandoned";
export const REVIEW_PILLS = ["waiting-on-you", "waiting-on-team", "approved-by-you", "waiting-on-author", "rejected-by-you"] as const;
export type ReviewPill = (typeof REVIEW_PILLS)[number];

export interface PrSummary {
  id: number;
  title: string;
  state: PrState;
  isDraft: boolean;
  repo: string;
  sourceBranch: string;
  targetBranch: string;
  /** Display name. */
  author: string;
  /** ISO time. */
  created: string;
  closed?: string;
  /** Only in "waiting for your review". */
  pill?: ReviewPill;
  url: string;
}

export interface PrReviewer {
  name: string;
  /** ADO's vote: 10, 5, 0, −5 or −10. */
  vote: number;
  required: boolean;
}

export const PR_FILE_CHANGES = ["add", "edit", "delete", "rename"] as const;
export interface PrFile {
  path: string;
  change: (typeof PR_FILE_CHANGES)[number];
  originalPath?: string;
}

export interface PrDetail extends PrSummary {
  reviewers: PrReviewer[];
  workItems: number[];
  threads: { open: number; resolved: number };
  files: PrFile[];
  filesTotal: number;
}

export interface CodeLine {
  n: number;
  text: string;
  hit?: true;
}

export interface CodeHit {
  repo: string;
  branch: string;
  path: string;
  url: string;
  lines: CodeLine[];
}

export interface CodeExcerpt {
  repo: string;
  branch: string;
  path: string;
  url: string;
  from: number;
  to: number;
  total: number;
  lines: CodeLine[];
  truncated: boolean;
}

export interface DiffLine {
  kind: "ctx" | "add" | "del";
  old?: number;
  new?: number;
  text: string;
}

export interface CodeDiff {
  prId: number;
  repo: string;
  path: string;
  originalPath?: string;
  change: PrFile["change"];
  added: number;
  removed: number;
  url: string;
  hunks: { header: string; lines: DiffLine[] }[];
  truncated: boolean;
}

/** A row in the work item list (wi-list): what the list tools already fetched with the user's token. */
export interface WorkItemListRow {
  id: number;
  title: string;
  type: string;
  state: string;
  /** Display name, when the tool provided it (the search). */
  assignedTo?: string;
}

export type CodeCard =
  | { kind: "pr-list"; key: string; heading: string; prs: PrSummary[]; total: number }
  | { kind: "pr"; key: string; pr: PrDetail }
  | { kind: "code-hits"; key: string; query: string; total: number; hits: CodeHit[] }
  | { kind: "code-file"; key: string; file: CodeExcerpt }
  | { kind: "code-diff"; key: string; diff: CodeDiff }
  /** The work item list (search, saved query, related) in the same card mechanism, only for clients with "list-card".
   * `total` is the number of hits (a minimum when `more`, i.e. there are more than the tool fetched). */
  | { kind: "wi-list"; key: string; heading?: string; total: number; more?: true; items: WorkItemListRow[] };

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** The card's key; the marker in the answer is "[card:<key>]". */
export const CODE_CARD_KEY = /^k[0-9a-z]{6}$/;

const MAX_TITLE = 200;
const MAX_NAME = 256;
const MAX_PATH = 1000;
const MAX_LINE = 1000;
const MAX_URL = 2000;
const MAX_PRS = 20;
const MAX_HITS = 8;
const MAX_LINES = 400;
const MAX_FILES = 50;
const MAX_REVIEWERS = 30;
const MAX_WORK_ITEMS = 50;
const MAX_HUNKS = 100;
/** At most this many rows in the work item list. */
export const MAX_LIST_ROWS = 25;

/** Invalid card: thrown inside the check and becomes null to the caller. */
class Invalid extends Error {}

function str(x: unknown, max: number): string {
  if (typeof x !== "string") throw new Invalid();
  return x.slice(0, max);
}
function optStr(x: unknown, max: number): string | undefined {
  return x === undefined ? undefined : str(x, max);
}
function int(x: unknown): number {
  if (typeof x !== "number" || !Number.isSafeInteger(x)) throw new Invalid();
  return x;
}
function bool(x: unknown): boolean {
  if (typeof x !== "boolean") throw new Invalid();
  return x;
}
function oneOf<T extends string>(x: unknown, values: readonly T[]): T {
  if (!values.includes(x as T)) throw new Invalid();
  return x as T;
}
function rec(x: unknown): Record<string, unknown> {
  if (!isRecord(x)) throw new Invalid();
  return x;
}
function list<T>(x: unknown, max: number, item: (v: unknown) => T): T[] {
  if (!Array.isArray(x)) throw new Invalid();
  return x.slice(0, max).map(item);
}
/** Only http(s) URLs without credentials; anything else (javascript:, data:, user:pass@ …) makes the card invalid.
 * The parsed URL is returned (`href`), so what is checked is exactly what ends up in the link. */
function url(x: unknown): string {
  const s = str(x, MAX_URL);
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new Invalid();
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Invalid();
  if (u.username || u.password) throw new Invalid();
  return u.href;
}
/** Optional fields are only included when present, so the card compares equal after a round trip. */
function withOpt<T extends object>(base: T, extra: Record<string, unknown>): T {
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) (base as Record<string, unknown>)[k] = v;
  return base;
}

function prSummary(x: unknown): PrSummary {
  const o = rec(x);
  return withOpt(
    {
      id: int(o.id),
      title: str(o.title, MAX_TITLE),
      state: oneOf(o.state, ["active", "completed", "abandoned"] as const),
      isDraft: bool(o.isDraft),
      repo: str(o.repo, MAX_NAME),
      sourceBranch: str(o.sourceBranch, MAX_NAME),
      targetBranch: str(o.targetBranch, MAX_NAME),
      author: str(o.author, MAX_NAME),
      created: str(o.created, 40),
      url: url(o.url),
    },
    { closed: optStr(o.closed, 40), pill: o.pill === undefined ? undefined : oneOf(o.pill, REVIEW_PILLS) },
  );
}

function prDetail(x: unknown): PrDetail {
  const o = rec(x);
  const threads = rec(o.threads);
  return {
    ...prSummary(o),
    reviewers: list(o.reviewers, MAX_REVIEWERS, (r) => {
      const v = rec(r);
      return { name: str(v.name, MAX_NAME), vote: int(v.vote), required: bool(v.required) };
    }),
    workItems: list(o.workItems, MAX_WORK_ITEMS, int),
    threads: { open: int(threads.open), resolved: int(threads.resolved) },
    files: list(o.files, MAX_FILES, (f) => {
      const v = rec(f);
      return withOpt(
        { path: str(v.path, MAX_PATH), change: oneOf(v.change, PR_FILE_CHANGES) },
        { originalPath: optStr(v.originalPath, MAX_PATH) },
      );
    }),
    filesTotal: int(o.filesTotal),
  };
}

function codeLine(x: unknown): CodeLine {
  const o = rec(x);
  return withOpt({ n: int(o.n), text: str(o.text, MAX_LINE) }, { hit: o.hit === true ? (true as const) : undefined });
}

function codeHit(x: unknown): CodeHit {
  const o = rec(x);
  return { repo: str(o.repo, MAX_NAME), branch: str(o.branch, MAX_NAME), path: str(o.path, MAX_PATH), url: url(o.url), lines: list(o.lines, MAX_LINES, codeLine) };
}

function excerpt(x: unknown): CodeExcerpt {
  const o = rec(x);
  return {
    repo: str(o.repo, MAX_NAME),
    branch: str(o.branch, MAX_NAME),
    path: str(o.path, MAX_PATH),
    url: url(o.url),
    from: int(o.from),
    to: int(o.to),
    total: int(o.total),
    lines: list(o.lines, MAX_LINES, codeLine),
    truncated: bool(o.truncated),
  };
}

function diffLine(x: unknown): DiffLine {
  const o = rec(x);
  return withOpt(
    { kind: oneOf(o.kind, ["ctx", "add", "del"] as const), text: str(o.text, MAX_LINE) },
    { old: o.old === undefined ? undefined : int(o.old), new: o.new === undefined ? undefined : int(o.new) },
  );
}

function codeDiff(x: unknown): CodeDiff {
  const o = rec(x);
  let budget = MAX_LINES;
  const hunks = list(o.hunks, MAX_HUNKS, (h) => {
    const v = rec(h);
    const lines = list(v.lines, Math.max(0, budget), diffLine);
    budget -= lines.length;
    return { header: str(v.header, 100), lines };
  });
  return withOpt(
    {
      prId: int(o.prId),
      repo: str(o.repo, MAX_NAME),
      path: str(o.path, MAX_PATH),
      change: oneOf(o.change, PR_FILE_CHANGES),
      added: int(o.added),
      removed: int(o.removed),
      url: url(o.url),
      hunks,
      truncated: bool(o.truncated),
    },
    { originalPath: optStr(o.originalPath, MAX_PATH) },
  );
}

function listRow(x: unknown): WorkItemListRow {
  const o = rec(x);
  const id = int(o.id);
  if (id <= 0) throw new Invalid();
  return withOpt(
    { id, title: str(o.title, MAX_TITLE), type: str(o.type, MAX_NAME), state: str(o.state, MAX_NAME) },
    { assignedTo: optStr(o.assignedTo, MAX_NAME) },
  );
}

/** The card from a chunk or storage: wrong shape → null; long texts and lists are truncated. */
export function checkCodeCard(x: unknown): CodeCard | null {
  try {
    const o = rec(x);
    const key = str(o.key, 7);
    if (!CODE_CARD_KEY.test(key) || o.key !== key) return null;
    switch (o.kind) {
      case "pr-list":
        return { kind: "pr-list", key, heading: str(o.heading, MAX_TITLE), prs: list(o.prs, MAX_PRS, prSummary), total: int(o.total) };
      case "pr":
        return { kind: "pr", key, pr: prDetail(o.pr) };
      case "code-hits":
        return { kind: "code-hits", key, query: str(o.query, MAX_TITLE), total: int(o.total), hits: list(o.hits, MAX_HITS, codeHit) };
      case "code-file":
        return { kind: "code-file", key, file: excerpt(o.file) };
      case "code-diff":
        return { kind: "code-diff", key, diff: codeDiff(o.diff) };
      case "wi-list":
        return withOpt(
          { kind: "wi-list" as const, key, total: int(o.total), items: list(o.items, MAX_LIST_ROWS, listRow) },
          { heading: optStr(o.heading, MAX_TITLE), more: o.more === undefined ? undefined : bool(o.more) || undefined },
        );
      default:
        return null;
    }
  } catch (e) {
    if (e instanceof Invalid) return null;
    throw e;
  }
}
