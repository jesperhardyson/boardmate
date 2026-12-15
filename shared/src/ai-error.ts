
// Error codes for when the AI service does not respond. Sent with the
// error chunk and Insights error responses, so the client can offer the right action (try again, new
// conversation, contact the administrator). An unknown code is treated as a regular error (the client
// shows the error text).
export const AI_ERROR_CODES = [
  "ai-unavailable",
  "ai-overloaded",
  "ai-timeout",
  "ai-configuration",
  "ai-quota",
  "ai-model",
  "ai-too-long",
  "ai-interrupted",
  "ai-error",
  // This user has no AI connection: no personal key, and no shared key from the organization.
  "ai-not-configured",
] as const;
export type AiErrorCode = (typeof AI_ERROR_CODES)[number];

export function isAiErrorCode(x: unknown): x is AiErrorCode {
  return typeof x === "string" && (AI_ERROR_CODES as readonly string[]).includes(x);
}
