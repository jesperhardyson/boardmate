// Strings for the assistant's structured questions (QuestionCard, ask_user): a lazy part of its own in the hub, so the card
// carries only these and fill.
import { tr } from "./en";
export { fill } from "./en";

export const enAsk = {
  "ask.title": "Questions from the assistant",
  "ask.progress": "Question {n} of {total}",
  "ask.count": "{n} questions",
  "ask.cancel": "Cancel questions",
  "ask.back": "Back",
  "ask.skip": "Skip",
  "ask.next": "Next",
  "ask.send": "Send answers",
  "ask.other": "Other",
  "ask.otherSub": "Write your own",
  "ask.yourAnswer": "Your answer",
  "ask.skipped": "Skipped — the assistant decides",
  "ask.expired": "Not answered",
  "ask.keys": "1–{n} to pick · Enter for next · Esc cancels",
  "ask.answered": "Answered",
  "ask.chat": "Answered in the chat",
  "ask.cancelled": "Cancelled",
} as const;

export type AskStringKey = keyof typeof enAsk;

export const t = (key: AskStringKey): string => tr("ask", key) ?? enAsk[key];
