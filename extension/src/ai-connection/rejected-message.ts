import { ProviderError } from "@boardmate/shared/src/ai/chat-provider";
import { classifyAiError, type AiFailure } from "@boardmate/shared/src/ai/error-message";
import { CONNECTION as T } from "../i18n/en-connection";
import { fill } from "../i18n/en";
import type { KeyConnection } from "./connection";

/** An AI error as a failure. A rejected key also says whose key it is, and what the status means. With no key sent
 * (your own server may need none), a 401 or 403 means the server wants a key, not that a key was refused. */
export function classifyForKey(error: unknown, source: KeyConnection["source"], keySent = true): AiFailure {
  const failure = classifyAiError(error);
  const status = error instanceof ProviderError ? error.status : undefined;
  if (failure.code === "ai-configuration" && (status === 401 || status === 403)) {
    return { ...failure, message: keySent ? T.rejected[source][status] : T.needsKey[source] };
  }
  // The page's language: the engine's text is English.
  const message = failure.retryAfter === undefined ? T.failed[failure.code] : fill(T.failed.overloadedIn, { n: failure.retryAfter });
  return { ...failure, message };
}
