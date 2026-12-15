// The chat's structured questions (ask_user): the assistant asks 1–3 short multiple-choice questions when the
// answer changes what it does and can't be looked up. The UI always adds "Other" with free text and Skip; the model
// never writes "Other" itself. Checked in the engine (the tool) and again in the chat UI (the card), never trusted.

export const MAX_QUESTIONS = 3;
const MAX_TITLE = 120;
const MAX_HINT = 160;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 4;
const MAX_LABEL = 60;
const MAX_SUB = 80;

export interface AskOption {
  label: string;
  sub?: string;
}

export interface AskQuestion {
  title: string;
  hint?: string;
  kind: "single" | "multi";
  options: AskOption[];
}

export interface QuestionCard {
  questions: AskQuestion[];
}

const rec = (x: unknown): Record<string, unknown> | null => (typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : null);

/** A one-line text of 1..max characters (trimmed); undefined = missing or invalid. */
function line(x: unknown, max: number): string | undefined {
  if (typeof x !== "string") return undefined;
  const s = x.trim();
  return s !== "" && s.length <= max && !/[\r\n\u0000-\u001f]/.test(s) ? s : undefined;
}

function checkQuestion(x: unknown): AskQuestion | null {
  const o = rec(x);
  if (!o || (o.kind !== "single" && o.kind !== "multi") || !Array.isArray(o.options)) return null;
  const title = line(o.title, MAX_TITLE);
  if (!title) return null;
  const hint = o.hint === undefined ? undefined : line(o.hint, MAX_HINT);
  if (o.hint !== undefined && !hint) return null;
  if (o.options.length > MAX_OPTIONS + 1) return null;
  const options: AskOption[] = [];
  const seen = new Set<string>();
  for (const raw of o.options) {
    const opt = rec(raw);
    const label = line(opt?.label, MAX_LABEL);
    if (!opt || !label) return null;
    const sub = opt.sub === undefined ? undefined : line(opt.sub, MAX_SUB);
    if (opt.sub !== undefined && !sub) return null;
    const key = label.toLowerCase();
    // "Other" is always the UI's own choice (with free text).
    if (key === "other") continue;
    if (seen.has(key)) return null;
    seen.add(key);
    options.push(sub ? { label, sub } : { label });
  }
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) return null;
  return { title, ...(hint ? { hint } : {}), kind: o.kind, options };
}

/** The card with only known fields, or null when anything is out of bounds. */
export function checkQuestionCard(x: unknown): QuestionCard | null {
  const o = rec(x);
  if (!o || !Array.isArray(o.questions) || o.questions.length < 1 || o.questions.length > MAX_QUESTIONS) return null;
  const questions: AskQuestion[] = [];
  for (const q of o.questions) {
    const checked = checkQuestion(q);
    if (!checked) return null;
    questions.push(checked);
  }
  return { questions };
}

/** The user's answers as the message sent to the assistant: one line per question; null = skipped. */
export function formatAnswers(card: QuestionCard, answers: readonly (readonly string[] | null)[]): string {
  const lines = card.questions.map((q, i) => {
    const a = answers[i];
    return `${i + 1}. ${q.title} ${a && a.length > 0 ? a.join(", ") : "Skipped — you decide."}`;
  });
  return `Answers:\n${lines.join("\n")}`;
}
