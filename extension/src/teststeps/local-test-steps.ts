import { parseSteps } from "@boardmate/shared/src/test-steps";
import { STEP_LIMITS, validateSuggestion } from "@boardmate/shared/src/test-steps-diff";
import type { TestStepsResponse } from "@boardmate/shared/src/dto";
import { collectAnswer } from "@boardmate/shared/src/ai/collect-answer";
import { ADO_NOT_RESPONDING } from "@boardmate/shared/src/ai/engine/ado-fetch";
import { inPageLanguage, unreadable } from "../i18n/en-engine";
import { OpenRouterProvider } from "@boardmate/shared/src/ai/openai-compatible";
import { readTestCaseContext, type TestCaseRead } from "@boardmate/shared/src/ai/test-case-context";
import { buildTestStepsMessages, parseTestStepsAnswer } from "@boardmate/shared/src/ai/test-steps-prompt";
import type { KeyConnection } from "../ai-connection/connection";
import { classifyForKey } from "../ai-connection/rejected-message";

// Test steps in the browser: nothing is written here. The dialog shows
// the suggestion, and writes the chosen steps itself with the user's token and a rev test.

const AI_TIMEOUT_MS = 120_000;

export interface LocalTestStepsDeps {
  connection: KeyConnection;
  getToken: () => Promise<string>;
  adoBaseUrl: string;
  fetchFn?: typeof fetch;
  /** The dialog's signal: aborted when the dialog closes, which stops the reads and the AI call. */
  signal?: AbortSignal;
}

const fail = (message: string, extra: { code?: string; retryAfter?: number } = {}): Error => Object.assign(new Error(message), extra);

async function typeFieldRefs(
  type: string,
  projectId: string,
  token: string,
  adoBaseUrl: string,
  fetchFn: typeof fetch,
  signal: AbortSignal | undefined,
): Promise<ReadonlySet<string> | null> {
  const res = await fetchFn(`${adoBaseUrl}/${encodeURIComponent(projectId)}/_apis/wit/workitemtypes/${encodeURIComponent(type)}/fields?api-version=7.0`, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { value?: { referenceName?: unknown }[] };
  return new Set((body.value ?? []).map((f) => f.referenceName).filter((r): r is string => typeof r === "string"));
}

export async function suggestTestStepsLocally(projectId: string, workItemId: number, deps: LocalTestStepsDeps): Promise<TestStepsResponse> {
  const fetchFn = deps.fetchFn ?? ((url: RequestInfo | URL, init?: RequestInit) => fetch(url, init));
  const token = await deps.getToken();

  let read: TestCaseRead;
  try {
    read = await readTestCaseContext(workItemId, {
      token,
      projectId,
      adoBaseUrl: deps.adoBaseUrl,
      fetchFn,
      ...(deps.signal ? { signal: deps.signal } : {}),
      typeFieldRefs: (type) => typeFieldRefs(type, projectId, token, deps.adoBaseUrl, fetchFn, deps.signal),
    });
  } catch {
    throw fail(inPageLanguage(ADO_NOT_RESPONDING));
  }
  if (read.kind === "not-found") throw fail(inPageLanguage("work item not found"));
  if (read.kind === "not-a-test-case") throw fail("Test steps are for test cases.", { code: "not-a-test-case" });
  const ctx = read.context;
  // Steps we can't read are never sent to the model, and never overwritten.
  const base = parseSteps(ctx.stepsXml);
  if (!base) // The dialog shows its own text for the code (ts.unreadable).
  throw fail("The steps use a format Boardmate can't read, so they are left as they are.", { code: "steps-unreadable" });

  const { connection } = deps;
  const provider = new OpenRouterProvider({ apiKey: connection.apiKey, baseUrl: connection.baseUrl, auth: connection.auth, name: connection.provider, fetchFn });
  const answer = await collectAnswer(provider, buildTestStepsMessages(ctx, base, globalThis.__bmLang ?? "en"), { model: connection.model, signal: deps.signal ?? new AbortController().signal, timeoutMs: AI_TIMEOUT_MS });
  if (answer.error !== undefined) {
    const failure = classifyForKey(answer.error, connection.source, connection.apiKey !== "");
    throw fail(failure.message, { code: failure.code, ...(failure.retryAfter ? { retryAfter: failure.retryAfter } : {}) });
  }
  const checked = validateSuggestion(base, parseTestStepsAnswer(answer.raw), STEP_LIMITS);
  if (!checked || !("items" in checked)) throw fail(unreadable("unreadable.testSteps"));

  const sharedTitles = new Map(ctx.shared.map((s) => [s.id, s.title]));
  const sharedRefs = [...new Set(base.items.flatMap((i) => (i.kind === "shared" ? [i.ref] : [])))];
  return {
    rev: ctx.rev,
    title: ctx.title,
    mode: base.items.length > 0 ? "improve" : "write",
    base,
    suggested: checked.items,
    basis: {
      requirements: ctx.requirements.map((r) => ({ id: r.id, title: r.title, criteria: r.criteriaCount })),
      siblings: ctx.siblings.length,
      shared: sharedRefs.map((id) => ({ id, title: sharedTitles.get(id) ?? "" })),
    },
  };
}
