import { ProviderError } from "@boardmate/shared/src/ai/chat-provider";
import { classifyAiError, type AiFailure } from "@boardmate/shared/src/ai/error-message";
import { CONNECTION as T } from "../i18n/en-connection";
import type { KeyConnection } from "./connection";

/** An AI error as a failure. A rejected key also says whose key it is, and what the status means. */
export function classifyForKey(error: unknown, source: KeyConnection["source"]): AiFailure {
  const failure = classifyAiError(error);
  const status = error instanceof ProviderError ? error.status : undefined;
  return failure.code === "ai-configuration" && (status === 401 || status === 403) ? { ...failure, message: T.rejected[source][status] } : failure;
}
