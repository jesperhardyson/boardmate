import { isRecord } from "../chat/chunk-shapes";
import {
  isToolName,
  MAX_HISTORY_CHARS,
  MAX_QUESTION_CHARS,
  MAX_QUESTIONS,
  readQuestions,
  testQuestionsKey,
  type QuestionTurn,
  type SavedQuestion,
} from "../chat/test-questions";

// The export view's read: each saved entry is checked before it's shown or downloaded (broken ones are dropped).
// The hub (chat/test-questions.ts) counts and adds without this check, for the hub's budget.

function parseTurn(x: unknown): QuestionTurn | null {
  if (!isRecord(x)) return null;
  const { role, content } = x;
  if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;
  return content.length <= MAX_HISTORY_CHARS ? { role, content } : null;
}

function parseQuestion(x: unknown): SavedQuestion | null {
  if (!isRecord(x)) return null;
  const { question, expectTool, history, savedAt } = x;
  if (typeof question !== "string" || question.trim() === "" || question.length > MAX_QUESTION_CHARS) return null;
  if (expectTool !== null && !isToolName(expectTool)) return null;
  if (typeof savedAt !== "number" || !Number.isFinite(savedAt)) return null;
  const q: SavedQuestion = { question, expectTool, savedAt };
  if (history !== undefined) {
    if (!Array.isArray(history) || history.length !== 2) return null;
    const turns = history.map(parseTurn);
    if (turns[0]?.role !== "user" || turns[1]?.role !== "assistant") return null;
    q.history = turns as QuestionTurn[];
  }
  return q;
}

/** The project's saved questions; broken entries are dropped, unreadable storage gives an empty list. */
export function loadQuestions(projectId: string): SavedQuestion[] {
  if (!projectId) return [];
  return readQuestions(projectId)
    .map(parseQuestion)
    .filter((q) => q !== null)
    .slice(-MAX_QUESTIONS);
}

/** Clears the project's list. False if storage couldn't be written (the list remains). */
export function clearQuestions(projectId: string): boolean {
  if (!projectId) return false;
  try {
    localStorage.removeItem(testQuestionsKey(projectId));
    return true;
  } catch {
    return false;
  }
}

