import type { QuestionTurn, SavedQuestion } from "../chat/test-questions";

/**
 * The export view's logic (pure, testable). Work item numbers and @ names are replaced with neutral values before
 * the list is shown: `#123` → `#1` (the same number gets the same replacement in the whole export, in question
 * order) and `@name` → `@person`. It's a help, not a guarantee — the user sees and can edit exactly what's exported.
 */

export interface ExportRow {
  /** Stable key for the row in the view. */
  id: number;
  question: string;
  expectTool: string | null;
  history?: QuestionTurn[];
  /** "Include the previous question and answer" — unchecked by default. */
  includeHistory: boolean;
  /** Something was replaced automatically (then it can be undone). */
  anonymized: boolean;
  /** The user rewrote the question: then the text is saved as it stands, otherwise the original. */
  edited?: boolean;
  /** The saved original (for undo and the date). */
  original: SavedQuestion;
}

const ID_RE = /#(\d+)/g;
// Email addresses are replaced entirely, so the name before @ doesn't remain.
const EMAIL_RE = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
// @name, also "@First Last"; @me (the signed-in user) stays. Not @ in the middle of a word (email).
const PERSON_RE = /(?<![\p{L}\p{N}._%+-])@(?!me\b)[\p{L}\p{N}]+(?:[._-][\p{L}\p{N}]+)*(?: \p{Lu}[\p{L}-]*)*/gu;

/** Replaces # numbers and @ names in the questions and history, with one numbering for the whole export. */
export function anonymizeAll(saved: readonly SavedQuestion[]): ExportRow[] {
  const ids = new Map<string, number>();
  const clean = (text: string) =>
    text
      .replace(ID_RE, (_, id: string) => {
        if (!ids.has(id)) ids.set(id, ids.size + 1);
        return `#${ids.get(id)}`;
      })
      .replace(EMAIL_RE, "person@example.com")
      .replace(PERSON_RE, "@person");
  return saved.map((q, id) => {
    const question = clean(q.question);
    const history = q.history?.map((t) => ({ role: t.role, content: clean(t.content) }));
    const anonymized = question !== q.question || (history?.some((t, i) => t.content !== q.history![i].content) ?? false);
    return {
      id,
      question,
      expectTool: q.expectTool,
      ...(history ? { history } : {}),
      includeHistory: false,
      anonymized,
      original: q,
    };
  });
}

const FOLLOW_START = /^(and|but|also|then|so|same|what about|how about)(?![\p{L}])/iu;
// "it" is too common in the middle of standalone questions ("is it blocking …"): only at the end of the question.
const FOLLOW_WORD = /(^|[^\p{L}])(its|them|those|these|they|he|him|she|his|her|their|above|previous)(?![\p{L}])|(^|[^\p{L}])it\W*$/iu;

/** Does the question sound like a follow-up (needs the previous question and answer)? A simple heuristic. */
export function isFollowUp(question: string): boolean {
  const q = question.trim();
  if (/#\d/.test(q)) return false;
  return FOLLOW_START.test(q) || FOLLOW_WORD.test(q);
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The rows in the questions.json format: question, expectTool, history (if included) and note with the date. */
export function buildExport(rows: readonly ExportRow[]): object[] {
  return rows
    .filter((r) => r.question.trim() !== "")
    .map((r) => ({
      question: r.question.trim(),
      expectTool: r.expectTool,
      ...(r.includeHistory && r.history ? { history: r.history } : {}),
      note: `real question, saved ${isoDay(r.original.savedAt)}`,
    }));
}

export function exportFileName(now: number): string {
  return `test-questions-${isoDay(now)}.json`;
}
