import { isRecord } from "./chunk-shapes";

/**
 * Test questions for the eval: the user saves
 * a question of their own with "Save as test question". The list lives in `localStorage` per project — an EXPLICIT EXCEPTION
 * to the rule that the chat's content only lives in sessionStorage (the user's decision 2026-10-21): the questions
 * should be collectable over time, and they're only the user's own questions (with the previous question and answer, clipped)
 * that they chose to save. Nothing is sent anywhere; the export view shows the list before it's downloaded.
 * All access is in try/catch. The hub reads the list only to count and add; the export view
 * (testquestions/store.ts) checks each entry on read before anything is shown or downloaded.
 * This module is loaded lazily with the chat's storage (chat-persistence) — keep it small (the hub's budget).
 */

export interface QuestionTurn {
  role: "user" | "assistant";
  content: string;
}

export interface SavedQuestion {
  question: string;
  /** The tool the assistant used first in the answer; null = no tool. */
  expectTool: string | null;
  /** The previous question and answer (clipped), for follow-up questions. */
  history?: QuestionTurn[];
  /** When the question was saved (ms). */
  savedAt: number;
}

/** A chat turn as it is in the chat: `tool` is the answer's first tool (turn-tools) on the question turn. */
export interface CapturedTurn extends QuestionTurn {
  tool?: string | null;
  interrupted?: boolean;
}

export const MAX_QUESTIONS = 200;
export const MAX_QUESTION_CHARS = 1000;
export const MAX_HISTORY_CHARS = 500;
export const VERSION = 1;

export function testQuestionsKey(projectId: string): string {
  return `boardmate.testquestions.v${VERSION}.${projectId}`;
}

const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/;

/** A tool name (never arbitrary text). */
export function isToolName(x: unknown): x is string {
  return typeof x === "string" && TOOL_NAME.test(x);
}

/** Writes the list (at most MAX_QUESTIONS, the newest). Blocked storage or a full quota → false. */
export function storeQuestions(projectId: string, questions: readonly SavedQuestion[]): boolean {
  if (!projectId) return false;
  try {
    localStorage.setItem(testQuestionsKey(projectId), JSON.stringify({ v: VERSION, questions: questions.slice(-MAX_QUESTIONS) }));
    return true;
  } catch {
    return false;
  }
}

/**
 * The list as it is, without checking the entries (the hub counts and adds; the export view checks
 * each entry with `loadQuestions` before anything is shown or downloaded). Unreadable storage → empty list.
 */
export function readQuestions(projectId: string): unknown[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(testQuestionsKey(projectId)) ?? "null");
    return isRecord(data) && data.v === VERSION && Array.isArray(data.questions) ? data.questions : [];
  } catch {
    return [];
  }
}

export function countQuestions(projectId: string): number {
  return projectId ? readQuestions(projectId).length : 0;
}

/**
 * The question at `index` with the answer's first tool and the previous question and answer. Null if the turn isn't a
 * question or if the answer lacks turn-tools (error or interruption): then the question can't be saved.
 */
export function questionFromHistory(history: readonly CapturedTurn[], index: number, now: number): SavedQuestion | null {
  const turn = history[index];
  if (turn?.role !== "user" || (turn.tool !== null && !isToolName(turn.tool))) return null;
  const q: SavedQuestion = { question: turn.content.slice(0, MAX_QUESTION_CHARS), expectTool: turn.tool, savedAt: now };
  const before = history.slice(0, index);
  let prevUser = before.length - 1;
  while (prevUser >= 0 && before[prevUser].role !== "user") prevUser--;
  const answer = prevUser >= 0 ? before.slice(prevUser + 1).find((t) => t.role === "assistant") : undefined;
  if (answer) {
    q.history = [
      { role: "user", content: before[prevUser].content.slice(0, MAX_HISTORY_CHARS) },
      { role: "assistant", content: answer.content.slice(0, MAX_HISTORY_CHARS) },
    ];
  }
  return q;
}

/** Saves the question at `index` (the same question text replaces an older entry). False if it couldn't be saved. */
export function saveQuestion(projectId: string, history: readonly CapturedTurn[], index: number, now: number): boolean {
  const q = questionFromHistory(history, index, now);
  if (!q || !projectId) return false;
  const list = readQuestions(projectId).filter((x) => !isRecord(x) || x.question !== q.question);
  return storeQuestions(projectId, [...(list as SavedQuestion[]), q]);
}
