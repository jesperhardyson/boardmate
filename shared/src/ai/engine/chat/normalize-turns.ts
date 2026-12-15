export interface Turn {
  role: "user" | "assistant";
  content: string;
}

/**
 * Turns the conversation into strict user/assistant alternation, which strict chat templates (e.g. in some open models)
 * require after the system message: consecutive turns with the same role are merged
 * (blank line between) and leading assistant turns are dropped. Applies only to the
 * incoming history — never the system message or tool exchanges.
 */
export function normalizeTurns<T extends Turn>(turns: readonly T[]): Turn[] {
  const out: Turn[] = [];
  for (const turn of turns) {
    const last = out[out.length - 1];
    if (last && last.role === turn.role) {
      last.content = `${last.content}\n\n${turn.content}`;
    } else if (last || turn.role === "user") {
      out.push({ role: turn.role, content: turn.content });
    }
  }
  return out;
}
