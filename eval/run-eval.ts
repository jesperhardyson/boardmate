// Manual eval of tool choice. Run with `npm run eval`, never in CI.
// `npm run eval -- --models a,b` runs all questions against each model and compares; `--real` also reads
// eval/real-questions.json (real, reviewed questions) as its own column in the comparison.
// Sends each question (optionally after a saved history) to the real model,
// built as in the chat route (history window + context reminder), and reads
// the FIRST tool call. The tools are not run; no ADO calls are made. Every question costs the provider's tokens:
// `--limit 15` or `--only 1,5,9` runs a cheap subset, and each line and the run end with the tokens used.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadEvalConfig } from "./eval-config";
import { selectProvider } from "@boardmate/shared/src/ai/openai-compatible";
import type { ChatMessage, ChatProvider } from "@boardmate/shared/src/ai/chat-provider";
import { CHAT_TOOLS } from "@boardmate/shared/src/ai/engine/chat/tools";
import { evalSystemPrompt } from "./eval-prompt";
import { withCustomFields } from "@boardmate/shared/src/ai/engine/chat/tool-selection";
import { buildChatMessages, historyLimits, type HistoryLimits, type HistoryTurn } from "@boardmate/shared/src/ai/engine/chat/history-window";
import { buildConversationNote } from "@boardmate/shared/src/ai/engine/chat/conversation-note";
import type { RecentRef } from "@boardmate/shared";
import type { InsightsHelp } from "@boardmate/shared/src/insights";
import {
  matchesExpectation,
  scoreRun,
  type ActualCall,
  type Expectation,
  type QuestionOutcome,
} from "./eval-match";
import {
  checkQuestionFile,
  compareModels,
  formatComparison,
  isKnownExpectation,
  addUsage,
  formatUsage,
  parseEvalArgs,
  selectQuestions,
  type ModelRun,
  type UsageTotals,
  type QuestionResult,
  type QuestionSet,
} from "./eval-compare";

interface Question extends Expectation {
  question: string;
  /** Project context to include (same build function as the chat route). */
  context?: string;
  /** Saved history before the question (as the client sends it). Goes through the same
   * history window as the chat route. */
  history?: HistoryTurn[];
  /** Most recently mentioned work items (as the client sends them); same conversation note as the chat route. */
  recentRefs?: RecentRef[];
  /** The project's types in the conversation note (the route fetches them from ADO). */
  projectTypes?: string[];
  /** "Help me" in the Insights panel (like ChatRequest.insightsHelp): the help rule and the finding in the conversation note. */
  insightsHelp?: InsightsHelp;
  /** Tool calls already made in the turn (e.g. get_work_item): the scoring applies to the call after them. */
  seedTools?: SeedTool[];
  /** Free text for whoever runs the eval (never sent to the model). */
  note?: string;
}

interface SeedTool {
  name: string;
  args: Record<string, unknown>;
  /** The tool's result as the model sees it. */
  result: string;
}

/** An earlier call and its result, as runChatLoop puts them after the user turn. */
function seedMessages(seed: readonly SeedTool[]): ChatMessage[] {
  return seed.flatMap((t, i): ChatMessage[] => [
    { role: "assistant", content: "", toolCalls: [{ id: `seed${i}`, name: t.name, argumentsJson: JSON.stringify(t.args) }] },
    { role: "tool", toolCallId: `seed${i}`, content: t.result },
  ]);
}

/** A call's arguments; invalid JSON counts as empty arguments (the tool name is still scored). */
function parseArgs(json: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(json || "{}");
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function firstToolCall(
  provider: ChatProvider,
  question: string,
  opts: {
    model: string;
    timeoutMs: number;
    context?: string;
    history?: HistoryTurn[];
    recentRefs?: RecentRef[];
    projectTypes?: string[];
    insightsHelp?: InsightsHelp;
    seedTools?: SeedTool[];
    limits: HistoryLimits;
  },
): Promise<ActualCall & { text: string; usage: UsageTotals }> {
  const abort = new AbortController();
  try {
    const { messages } = buildChatMessages({
      systemPrompt: evalSystemPrompt(opts.insightsHelp),
      context: opts.context ?? "",
      history: [...(opts.history ?? []), { role: "user", content: question }],
      limits: opts.limits,
      conversationNote: buildConversationNote({
        recentRefs: opts.recentRefs,
        types: opts.projectTypes,
        ...(opts.insightsHelp ? { insightsFinding: opts.insightsHelp } : {}),
      }),
    });
    const stream = provider.stream([...messages, ...seedMessages(opts.seedTools ?? [])], {
      model: opts.model,
      signal: abort.signal,
      timeoutMs: opts.timeoutMs,
      tools: CHAT_TOOLS.map((t) => (t.name === "propose_field_update" ? withCustomFields(t) : t)),
    });
    let text = "";
    const usage: UsageTotals = { tokensIn: 0, tokensOut: 0, cachedIn: 0 };
    for await (const chunk of stream) {
      text += chunk.text ?? "";
      if (chunk.done || chunk.toolCalls) addUsage(usage, chunk);
      const [call, ...rest] = chunk.toolCalls ?? [];
      if (call) {
        return { tool: call.name, args: parseArgs(call.argumentsJson), parallel: rest.map((c) => ({ tool: c.name, args: parseArgs(c.argumentsJson) })), text, usage };
      }
      if (chunk.done) break;
    }
    return { tool: null, args: {}, text, usage };
  } finally {
    abort.abort();
  }
}

/** The question file, or null if it is missing (real-questions.json is optional). */
function readQuestions(name: string): Question[] | null {
  const path = fileURLToPath(new URL(`./${name}`, import.meta.url));
  if (!existsSync(path)) return null;
  return checkQuestionFile<Question>(JSON.parse(readFileSync(path, "utf8")), name);
}

/** Runs all questions against a model and prints one line per question (as before). */
async function runModel(
  provider: ChatProvider,
  model: string,
  questions: { set: QuestionSet; q: Question }[],
  config: ReturnType<typeof loadEvalConfig>,
): Promise<ModelRun & { usage: UsageTotals }> {
  const known = new Set(CHAT_TOOLS.map((t) => t.name));
  const results: QuestionResult[] = [];
  const usage: UsageTotals = { tokensIn: 0, tokensOut: 0, cachedIn: 0 };
  for (const { set, q } of questions) {
    const expected = `${q.expectTool ?? "(no tool)"} ${q.expectArgs ? JSON.stringify(q.expectArgs) : ""}`;
    const label = set === "real" ? `[real] ${q.question}` : q.question;
    let actual: ActualCall & { text: string; usage: UsageTotals };
    try {
      actual = await firstToolCall(provider, q.question, {
        model,
        timeoutMs: config.timeoutMs,
        context: q.context,
        history: q.history,
        recentRefs: q.recentRefs,
        projectTypes: q.projectTypes,
        insightsHelp: q.insightsHelp,
        seedTools: q.seedTools,
        limits: historyLimits(config),
      });
    } catch (e) {
      // Transport/auth errors say nothing about the tool choice; counted separately.
      results.push({ set, question: q.question, outcome: "error", tool: null });
      console.log(
        `ERR  | ${label}\n       expected: ${expected}\n       error:    ${e instanceof Error ? e.message : String(e)}`,
      );
      continue;
    }
    // A saved tool the eval does not know (e.g. removed) is not scored.
    const outcome: QuestionOutcome = !isKnownExpectation(q.expectTool, known)
      ? "unknown-tool"
      : matchesExpectation(actual, q)
        ? "hit"
        : "miss";
    results.push({ set, question: q.question, outcome, tool: actual.tool });
    addUsage(usage, actual.usage);
    const mark = outcome === "hit" ? "OK  " : outcome === "miss" ? "MISS" : "UNKNOWN TOOL";
    console.log(
      `${mark} | ${label}\n       expected: ${expected}\n       actual:   ${
        actual.tool ?? "(no tool)"
      } ${JSON.stringify(actual.args)}${(actual.parallel ?? []).map((p) => ` + ${p.tool} ${JSON.stringify(p.args)}`).join("")}\n       ${formatUsage(actual.usage)}`,
    );
    // Context questions and Help me are judged manually: print the answer text so the format (and "suggestion", not "fixed") can be read.
    if (q.note) console.log(`       note:     ${q.note}`);
    if (q.context || q.history || q.insightsHelp) console.log(`       answer:   ${JSON.stringify(actual.text)}`);
  }
  return { model, results, usage };
}

function summary(run: ModelRun, set: QuestionSet, label: string): void {
  const outcomes = run.results.filter((r) => r.set === set).map((r) => r.outcome);
  if (outcomes.length === 0) return;
  const score = scoreRun(outcomes);
  const pct = score.accuracyPct === null ? "–" : `${score.accuracyPct.toFixed(1)} %`;
  console.log(`\n${label}Accuracy: ${score.hits}/${score.scored} (${pct}) (errors excluded)`);
  if (score.unknownTools > 0) console.log(`Unknown tool: ${score.unknownTools} questions were not scored (not in CHAT_TOOLS)`);
  if (score.errors > 0) {
    console.log(`Errors (transport/auth): ${score.errors} of ${outcomes.length} questions; the run is incomplete`);
    process.exitCode = 1;
  }
}

async function main(): Promise<void> {
  // Flags first, so a typo stops before any model calls are made.
  const args = parseEvalArgs(process.argv.slice(2));
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file: rely on the environment.
  }
  const config = loadEvalConfig(process.env);
  const provider = selectProvider(process.env);
  const own = readQuestions("questions.json");
  if (own === null) throw new Error("eval/questions.json is missing");
  const real = args.real ? readQuestions("real-questions.json") : null;
  if (args.real && real === null) console.log("--real: eval/real-questions.json does not exist; only the own questions are run.\n");
  const questions = selectQuestions(
    [...own.map((q) => ({ set: "own" as const, q })), ...(real ?? []).map((q) => ({ set: "real" as const, q }))],
    args,
  );
  const models = args.models ?? [config.defaultModel];

  const runs: ModelRun[] = [];
  for (const model of models) {
    const counts =
      args.limit || args.only ? `${questions.length} selected` : real ? `${own.length} + ${real.length} real` : `${own.length}`;
    console.log(`${runs.length > 0 ? "\n\n" : ""}Provider: ${provider.name}, model: ${model}, questions: ${counts}\n`);
    const run = await runModel(provider, model, questions, config);
    runs.push(run);
    summary(run, "own", real ? "Own questions: " : "");
    if (real) summary(run, "real", "Real questions: ");
    console.log(`Usage (${model}): ${formatUsage(run.usage)}`);
  }
  if (runs.length > 1 || real) console.log(`\n${formatComparison(compareModels(runs))}`);
}

// Entrypoint: the file only runs via `npm run eval`. Testable logic lives in eval-match.ts and eval-compare.ts.
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
