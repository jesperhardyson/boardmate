import { checkQuestionCard } from "@boardmate/shared/src/ask-user";
import type { ToolDefinition } from "@boardmate/shared/src/ai/chat-provider";
import type { ToolResult } from "./tool-common";

// ask_user: structured questions to the user. Never touches Azure DevOps — the arguments are checked and
// returned as the question card's payload; the chat route sends it (only to clients with "ask-user") and ends the turn,
// so the model waits for the answers, which come as the next user message. Classified "proposal": the result is the
// engine's own text, never ADO content.

export const ASK_USER_TOOL: ToolDefinition = {
  name: "ask_user",
  description: "Asks the user 1–3 multiple-choice questions (2–4 options; the UI adds Other and Skip) and ends your answer; the answers come next.",
  parameters: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            title: { type: "string" },
            hint: { type: "string" },
            kind: { type: "string", enum: ["single", "multi"] },
            options: { type: "array", items: { type: "object", properties: { label: { type: "string" }, sub: { type: "string" } }, required: ["label"] } },
          },
          required: ["title", "kind", "options"],
        },
      },
    },
    required: ["questions"],
  },
};

export function askUser(args: Record<string, unknown>): ToolResult {
  const questionCard = checkQuestionCard(args);
  if (!questionCard) {
    return {
      ok: false,
      content:
        "invalid questions — 1–3 questions, each a one-line title (≤120), optional hint (≤160), kind single or multi, and 2–4 " +
        "distinct options (label ≤60, sub ≤80); don't add Other",
    };
  }
  return { ok: true, content: "The questions are shown. End your answer now and wait for the answers.", questionCard };
}
