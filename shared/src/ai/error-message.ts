import type { AiErrorCode } from "../index";
import { ProviderError } from "./chat-provider";

// An error from the AI service as a code and a text: the code
// lets the client offer the right action, the text says what happened and what the user can do.

export interface AiFailure {
  code: AiErrorCode;
  message: string;
  /** Only ai-overloaded: seconds to wait, when the service specified it. */
  retryAfter?: number;
}

const TEXT: Record<AiErrorCode, string> = {
  "ai-unavailable": "The AI service can't be reached right now. Try again in a moment.",
  "ai-overloaded": "The AI service is temporarily overloaded. Try again in a moment.",
  "ai-timeout": "The AI service didn't respond in time. Try again, or ask a shorter question.",
  "ai-configuration": "The AI service rejected the request (key or permissions). Contact your administrator.",
  "ai-quota": "The AI service isn't accepting more requests right now: the quota or credits have run out. Contact your administrator.",
  "ai-model": "The model isn't available in the AI service. Contact your administrator.",
  "ai-too-long": "The question and conversation are too long for the model. Start a new conversation or shorten your question.",
  "ai-interrupted": "The answer was cut off because the AI service stopped responding. Try again.",
  "ai-error": "Something went wrong while generating. Try again.",
  "ai-not-configured":
    "Set up the AI connection: add your own key, or ask an organization administrator to share one in Organization settings → Boardmate → AI connection.",
};

/** The text for a code (for failures that don't come from a provider error). */
export function aiErrorText(code: AiErrorCode): string {
  return TEXT[code];
}

function codeOf(e: ProviderError): AiErrorCode {
  if (e.kind === "network") return "ai-unavailable";
  if (e.kind === "timeout") return "ai-timeout";
  if (e.kind === "interrupted") return "ai-interrupted";
  if (e.kind === "too-long") return "ai-too-long";
  if (e.kind === "model") return "ai-model";
  if (e.kind === "quota") return "ai-quota";
  const s = e.status;
  if (s === 402) return "ai-quota";
  if (s === 429) return "ai-overloaded";
  if (s === 401 || s === 403) return "ai-configuration";
  if (s === 404) return "ai-model";
  if (s !== undefined && s >= 500) return "ai-unavailable";
  return "ai-error";
}

export function classifyAiError(error: unknown): AiFailure {
  if (!(error instanceof ProviderError)) return { code: "ai-error", message: TEXT["ai-error"] };
  const code = codeOf(error);
  if (code === "ai-overloaded" && error.retryAfter !== undefined && Number.isFinite(error.retryAfter) && error.retryAfter > 0) {
    const retryAfter = Math.ceil(error.retryAfter);
    return { code, retryAfter, message: `The AI service is temporarily overloaded. Try again in ${retryAfter} seconds.` };
  }
  return { code, message: TEXT[code] };
}

/** Just the text (older callers). */
export function generationErrorMessage(error: unknown): string {
  return classifyAiError(error).message;
}
