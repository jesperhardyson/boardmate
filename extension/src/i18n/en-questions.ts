// The export view for test questions (the `questions-dialog` dialog).
import { tr } from "./en";
export { fill } from "./en";

export const enQuestions = {
  "questions.title": "Test questions ({n})",
  "questions.intro":
    "The questions you saved with \"Save as test question\" only exist in this browser. Review them before you download the file and hand it to the team that maintains the eval.",
  "questions.notGuarantee":
    "Work item numbers (#123) and names after @ were replaced automatically. That's a help, not a guarantee: read through the text and remove anything that shouldn't be shared.",
  "questions.empty": "No saved test questions. Save a question with the button next to your message in the chat.",
  "questions.question": "Question {n}",
  "questions.expectTool": "Expected tool",
  "questions.noTool": "(no tool)",
  "questions.unknownTool": "{name} (unknown tool)",
  "questions.includeHistory": "Include the previous question and answer",
  "questions.historyUser": "Previous question",
  "questions.historyAssistant": "Answer",
  "questions.followUp": "Sounds like a follow-up — include the previous question and answer.",
  "questions.followUpNoHistory": "Sounds like a follow-up, but the previous question and answer are missing. Rewrite the question or remove it.",
  "questions.replaced": "Work item numbers or @ names were replaced.",
  "questions.undo": "Undo replacement",
  "questions.remove": "Remove",
  "questions.removeLabel": "Remove question {n}",
  "questions.download": "Download (JSON)",
  "questions.clear": "Clear list",
  "questions.clearConfirm": "Clear the list? All saved test questions in the project will be removed.",
  "questions.clearYes": "Yes, clear the list",
  "questions.cancel": "Cancel",
  "questions.close": "Close",
  "questions.saveFailed": "Couldn't save the change in the browser (storage is blocked or full).",
} as const;

export type QuestionsStringKey = keyof typeof enQuestions;

export function t(key: QuestionsStringKey): string {
  return tr("questions", key) ?? enQuestions[key];
}
