// Manual eval of prompt templates (v2). Run with `npm run eval:templates`, never in CI.
// Builds the messages with the same buildTemplateMessages as /ai/complete, sends
// them to the real model and roughly checks the answer (template-checks.ts).
// Synthetic data only; no ADO calls are made.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadEvalConfig } from "./eval-config";
import { selectProvider } from "@boardmate/shared/src/ai/openai-compatible";
import { buildTemplateMessages } from "@boardmate/shared/src/ai/engine/prompts/template-messages";
import { checkTemplateOutput } from "./template-checks";
import { caseTemplate, type TemplateCase } from "./template-case";
import { addUsage, formatUsage, parseEvalArgs, selectQuestions, type UsageTotals } from "./eval-compare";

async function main(): Promise<void> {
  // `--limit N` / `--only 1,3` (case numbers): a cheaper run; every case costs the provider's tokens.
  const args = parseEvalArgs(process.argv.slice(2));
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file: rely on the environment.
  }
  const config = loadEvalConfig(process.env);
  const provider = selectProvider(process.env);
  const cases = selectQuestions(
    JSON.parse(readFileSync(fileURLToPath(new URL("./template-cases.json", import.meta.url)), "utf8")) as TemplateCase[],
    args,
  );
  const total: UsageTotals = { tokensIn: 0, tokensOut: 0, cachedIn: 0 };
  console.log(`Provider: ${provider.name}, model: ${config.defaultModel}, cases: ${cases.length}\n`);

  let passed = 0;
  let errors = 0;
  for (const c of cases) {
    const template = caseTemplate(c);
    const messages = buildTemplateMessages({
      template,
      values: c.values,
      related: c.wiki ? { wiki: c.wiki } : {},
      context: "",
      format: c.format,
      ...(c.targets ? { targets: c.targets } : {}),
    });
    const abort = new AbortController();
    let text = "";
    const usage: UsageTotals = { tokensIn: 0, tokensOut: 0, cachedIn: 0 };
    try {
      for await (const chunk of provider.stream(messages, {
        model: config.defaultModel,
        signal: abort.signal,
        timeoutMs: config.timeoutMs,
      })) {
        text += chunk.text ?? "";
        if (chunk.done) {
          addUsage(usage, chunk);
          break;
        }
      }
    } catch (e) {
      errors++;
      console.log(`ERR  | ${c.name}\n       error: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    } finally {
      abort.abort();
    }
    const result = checkTemplateOutput(text, c.expect);
    if (result.ok) passed++;
    console.log(`${result.ok ? "OK  " : "MISS"} | ${c.name}`);
    if (!result.ok) console.log(`       reasons: ${result.reasons.join("; ")}`);
    console.log(`       answer: ${JSON.stringify(text.slice(0, 600))}`);
    console.log(`       ${formatUsage(usage)}`);
    addUsage(total, usage);
  }
  console.log(`\nUsage: ${formatUsage(total)}`);
  console.log(`\nPassed: ${passed}/${cases.length - errors} (errors excluded)`);
  if (errors > 0) {
    console.log(`Errors (transport/auth): ${errors} of ${cases.length} cases; the run is incomplete`);
    process.exitCode = 1;
  }
}

// Entrypoint: the file only runs via `npm run eval:templates` (vite-node drops the script's path from argv, so an
// "am I the entry?" check can't work). Testable logic lives in template-case.ts and template-checks.ts.
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
