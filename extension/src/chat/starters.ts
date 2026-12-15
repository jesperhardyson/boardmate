import type { ChatStringKey } from "../i18n/en-chat";

export interface Starter {
  /** A short glyph in the card's icon tile (decoration). */
  icon: string;
  title: ChatStringKey;
  sub: ChatStringKey;
  /** What the card puts in the input; without it the title. A text ending in `#` opens the # list. */
  text?: ChatStringKey;
}

/** The starter cards in the empty state (2×2). A click fills in the input; the user sends. */
export const STARTERS: Starter[] = [
  { icon: "#", title: "chat.starterSprint", sub: "chat.starterSprintSub" },
  { icon: "!", title: "chat.starterCriteria", sub: "chat.starterCriteriaSub", text: "chat.starterCriteriaText" },
  { icon: "+", title: "chat.starterBreakdown", sub: "chat.starterBreakdownSub", text: "chat.starterBreakdownText" },
  { icon: "~", title: "chat.starterWeek", sub: "chat.starterWeekSub", text: "chat.starterWeekText" },
];
