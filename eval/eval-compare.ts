// Pure logic for the eval's flags and the comparison between models (--models, --real). No side effects;
// imported by the tests. The run itself (run-eval.ts) is manual and never runs in CI.
import { scoreRun, type QuestionOutcome, type RunScore } from "./eval-match";
import { sanitizeInsightsHelp } from "@boardmate/shared/src/ai/engine/insights/help-rule";

export interface EvalArgs {
  /** Models to run against; null = current behavior (DEFAULT_MODEL). */
  models: string[] | null;
  /** Also read eval/real-questions.json (real questions). */
  real: boolean;
  /** Only the first N questions (a cheap smoke run: every question costs the provider's tokens). */
  limit?: number;
  /** Only these question numbers (1-based, in run order). */
  only?: number[];
}

/** Parses `npm run eval -- [--models a,b] [--real]`. Unknown flag or empty model list → Error. */
export function parseEvalArgs(argv: readonly string[]): EvalArgs {
  const args: EvalArgs = { models: null, real: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--real") {
      args.real = true;
    } else if (arg === "--models" || arg.startsWith("--models=")) {
      const value = arg === "--models" ? argv[++i] : arg.slice("--models=".length);
      const models = [...new Set((value ?? "").split(",").map((m) => m.trim()).filter(Boolean))];
      if (models.length === 0) throw new Error("--models requires a comma-separated list, e.g. --models gpt-4o-mini,gpt-4.1");
      args.models = models;
    } else if (arg === "--limit" || arg.startsWith("--limit=")) {
      const value = Number(arg === "--limit" ? argv[++i] : arg.slice("--limit=".length));
      if (!Number.isSafeInteger(value) || value < 1) throw new Error("--limit requires a positive number, e.g. --limit 15");
      args.limit = value;
    } else if (arg === "--only" || arg.startsWith("--only=")) {
      const value = arg === "--only" ? argv[++i] : arg.slice("--only=".length);
      const parts = (value ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      const only = [...new Set(parts.map(Number))];
      if (only.length === 0 || only.some((n) => !Number.isSafeInteger(n) || n < 1)) throw new Error("--only requires question numbers, e.g. --only 1,5,9");
      args.only = only;
    } else {
      throw new Error(`unknown flag: ${arg} (valid: --models a,b, --real, --limit N and --only 1,2)`);
    }
  }
  return args;
}

/** An expected tool the eval knows (null = no tool expected). */
export function isKnownExpectation(expectTool: string | null, known: ReadonlySet<string>): boolean {
  return expectTool === null || known.has(expectTool);
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isTurn = (x: unknown) => isObject(x) && (x.role === "user" || x.role === "assistant") && typeof x.content === "string";
/** A tool call already made in the turn (seedTools): name, arguments and the result the model sees. */
const isSeedTool = (x: unknown) => isObject(x) && typeof x.name === "string" && isObject(x.args) && typeof x.result === "string";

/**
 * Shape check of a question file (real-questions.json comes from users' exports): a list where each entry
 * has `question` (string), `expectTool` (string or null) and optionally `history` ({ role, content }[]),
 * `insightsHelp` (like ChatRequest.insightsHelp) and `seedTools` ({ name, args, result }[]). Errors →
 * Error with file name and index, before any model calls are made.
 */
export function checkQuestionFile<T>(data: unknown, name: string): T[] {
  if (!Array.isArray(data)) throw new Error(`${name}: not a list`);
  data.forEach((q, i) => {
    const ok =
      isObject(q) &&
      typeof q.question === "string" &&
      (q.expectTool === null || typeof q.expectTool === "string") &&
      (q.history === undefined || (Array.isArray(q.history) && q.history.every(isTurn))) &&
      (q.insightsHelp === undefined || sanitizeInsightsHelp(q.insightsHelp) !== undefined) &&
      (q.seedTools === undefined || (Array.isArray(q.seedTools) && q.seedTools.every(isSeedTool))) &&
      (q.rejectArgText === undefined ||
        (isObject(q.rejectArgText) &&
          Object.values(q.rejectArgText).every((v) => Array.isArray(v) && v.every((t) => typeof t === "string"))));
    if (!ok) throw new Error(`${name}[${i}]: requires question (text), expectTool (text or null) and optionally history [{ role, content }]`);
  });
  return data as T[];
}

export type QuestionSet = "own" | "real";

export interface QuestionResult {
  set: QuestionSet;
  question: string;
  outcome: QuestionOutcome;
  /** The first tool the model chose (null = none), regardless of outcome. */
  tool: string | null;
}

export interface ModelRun {
  model: string;
  results: QuestionResult[];
}

export interface Comparison {
  rows: { model: string; own: RunScore; real: RunScore | null }[];
  /** Questions where the models chose different tools ("error" = the model could not be reached). */
  disagreements: { set: QuestionSet; question: string; tools: Record<string, string | null> }[];
}

const outcomesOf = (run: ModelRun, set: QuestionSet) => run.results.filter((r) => r.set === set).map((r) => r.outcome);

/** Accuracy per model (own and real questions separately) and questions where the models chose differently. */
export function compareModels(runs: readonly ModelRun[]): Comparison {
  const hasReal = runs.some((r) => r.results.some((x) => x.set === "real"));
  const rows = runs.map((run) => ({
    model: run.model,
    own: scoreRun(outcomesOf(run, "own")),
    real: hasReal ? scoreRun(outcomesOf(run, "real")) : null,
  }));
  const disagreements: Comparison["disagreements"] = [];
  const first = runs[0];
  if (first && runs.length > 1) {
    first.results.forEach((r, i) => {
      const tools: Record<string, string | null> = {};
      for (const run of runs) {
        const x = run.results[i];
        tools[run.model] = x?.outcome === "error" ? "error" : (x?.tool ?? null);
      }
      if (new Set(Object.values(tools)).size > 1) disagreements.push({ set: r.set, question: r.question, tools });
    });
  }
  return { rows, disagreements };
}

function scoreText(s: RunScore): string {
  const parts = [s.accuracyPct === null ? "–" : `${s.hits}/${s.scored} (${s.accuracyPct.toFixed(1)} %)`];
  if (s.unknownTools > 0) parts.push(`${s.unknownTools} unknown ${s.unknownTools === 1 ? "tool" : "tools"}`);
  if (s.errors > 0) parts.push(`${s.errors} ${s.errors === 1 ? "error" : "errors"}`);
  return parts.join(", ");
}

/** The comparison as text: one row per model (real questions in their own column) and the questions with different choices. */
export function formatComparison(c: Comparison): string {
  const hasReal = c.rows.some((r) => r.real !== null);
  const header = ["Model", "Own questions", ...(hasReal ? ["Real questions"] : [])];
  const table = [header, ...c.rows.map((r) => [r.model, scoreText(r.own), ...(r.real ? [scoreText(r.real)] : [])])];
  const widths = header.map((_, i) => Math.max(...table.map((row) => (row[i] ?? "").length)));
  const line = (row: string[]) => row.map((cell, i) => cell.padEnd(widths[i])).join(" | ").trimEnd();
  const out = ["Comparison (accuracy; errors and unknown tools are not counted)", line(header), widths.map((w) => "-".repeat(w)).join("-|-")];
  for (const row of table.slice(1)) out.push(line(row));
  if (c.disagreements.length > 0) {
    out.push("", `Questions where the models chose different tools (${c.disagreements.length}):`);
    for (const d of c.disagreements) {
      out.push(`  [${d.set}] ${d.question}`);
      for (const [model, tool] of Object.entries(d.tools)) out.push(`      ${model}: ${tool ?? "(no tool)"}`);
    }
  }
  return out.join("\n");
}

/** The questions to run: --only by number (1-based), then --limit the first N. */
export function selectQuestions<T>(questions: readonly T[], args: EvalArgs): T[] {
  const picked = args.only ? questions.filter((_, i) => args.only!.includes(i + 1)) : [...questions];
  return args.limit ? picked.slice(0, args.limit) : picked;
}

export interface UsageTotals {
  tokensIn: number;
  tokensOut: number;
  cachedIn: number;
}

/** Adds one model call's usage (as the provider reported or approximated it) to a run's totals. */
export function addUsage(total: UsageTotals, u: { tokensIn?: number; tokensOut?: number; cachedIn?: number }): void {
  total.tokensIn += u.tokensIn ?? 0;
  total.tokensOut += u.tokensOut ?? 0;
  total.cachedIn += u.cachedIn ?? 0;
}

/** "tokens in 2,000 (cached 800, 40 %) · out 30". */
export function formatUsage(u: UsageTotals): string {
  const n = (x: number) => x.toLocaleString("en");
  const share = u.tokensIn > 0 ? Math.round((100 * u.cachedIn) / u.tokensIn) : 0;
  return `tokens in ${n(u.tokensIn)} (cached ${n(u.cachedIn)}, ${share} %) · out ${n(u.tokensOut)}`;
}

