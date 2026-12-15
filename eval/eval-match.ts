// Pure matching logic for the eval set. No side effects; imported by the tests.

export interface ActualCall {
  /** Name of the first tool call, or null if the model answered without a tool. */
  tool: string | null;
  args: Record<string, unknown>;
  /** The other tool calls of the same first round (the prompt asks for independent reads in one step). */
  parallel?: { tool: string; args: Record<string, unknown> }[];
}

export interface Expectation {
  /** null = no tool call expected. */
  expectTool: string | null;
  /** Subset of arguments that must be present. If missing, any arguments match. */
  expectArgs?: Record<string, unknown>;
  /** Text that must not appear in an argument (e.g. an existing criterion in an append). Compared as words:
   * case, list markers, punctuation and HTML tags do not matter. */
  rejectArgText?: Record<string, string[]>;
}

/** The words in a text, lowercase, with a space before and after (so only whole words match). */
const wordsOf = (s: string): string => ` ${(s.replace(/<[^<>]*>/g, " ").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;

function containsRejected(args: Record<string, unknown>, reject: Record<string, string[]>): boolean {
  return Object.entries(reject).some(([key, texts]) => {
    const value = args[key];
    return typeof value === "string" && texts.some((t) => wordsOf(value).includes(wordsOf(t)));
  });
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function valueMatches(actual: unknown, expected: unknown): boolean {
  if (typeof expected === "string") {
    return typeof actual === "string" && actual.toLowerCase() === expected.toLowerCase();
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return false;
    // Order-independent: each expected element must pair with its own actual element.
    const remaining = [...actual];
    for (const e of expected) {
      const i = remaining.findIndex((a) => valueMatches(a, e));
      if (i === -1) return false;
      remaining.splice(i, 1);
    }
    return true;
  }
  if (isPlainObject(expected)) {
    return isPlainObject(actual) && subsetMatches(actual, expected);
  }
  return actual === expected;
}

function subsetMatches(actual: Record<string, unknown>, expected: Record<string, unknown>): boolean {
  return Object.entries(expected).every(
    ([key, value]) => key in actual && valueMatches(actual[key], value),
  );
}

export function matchesExpectation(actual: ActualCall, expected: Expectation): boolean {
  if (expected.expectTool !== null && actual.parallel?.some((p) => matchesExpectation({ tool: p.tool, args: p.args }, expected))) return true;
  if (actual.tool !== expected.expectTool) return false;
  if (expected.rejectArgText && containsRejected(actual.args, expected.rejectArgText)) return false;
  if (expected.expectTool === null || !expected.expectArgs) return true;
  return subsetMatches(actual.args, expected.expectArgs);
}

/** Outcome per question: hit, miss, transport/auth error (the model could not be reached) or an expected tool
 * the eval does not know ("unknown tool", e.g. removed since the question was saved). */
export type QuestionOutcome = "hit" | "miss" | "error" | "unknown-tool";

export interface RunScore {
  hits: number;
  misses: number;
  errors: number;
  /** Questions with an unknown expected tool; not counted in the accuracy. */
  unknownTools: number;
  /** Questions actually scored (hits + misses); errors and unknown tools are not included. */
  scored: number;
  /** Accuracy over the scored questions; null if none were scored. */
  accuracyPct: number | null;
}

/** Pure tally: errors and unknown tools are counted separately and do not affect the accuracy. */
export function scoreRun(outcomes: QuestionOutcome[]): RunScore {
  const count = (o: QuestionOutcome) => outcomes.filter((x) => x === o).length;
  const hits = count("hit");
  const misses = count("miss");
  const scored = hits + misses;
  return {
    hits,
    misses,
    errors: count("error"),
    unknownTools: count("unknown-tool"),
    scored,
    accuracyPct: scored > 0 ? (hits / scored) * 100 : null,
  };
}
