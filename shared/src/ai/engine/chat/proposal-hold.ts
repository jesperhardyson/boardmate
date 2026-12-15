import type { SseChunk } from "@boardmate/shared";

// The plan guard (clients with "plan"): a new sprint/a new area and other suggestions in the SAME reply must be
// ONE plan (the node step first, then e.g. for-each/move with value "(1)"). Otherwise the model tends to suggest
// the node and move the work items to an EXISTING sprint in a separate card (the sprint to be created doesn't
// exist yet) — two cards that contradict each other.
//
// Design (in the engine only, the chat UI is unchanged):
// - With the guard active, the single suggestion cards (node, field, create, move, link) are held in the engine
//   and sent only when the turn's tool loop is done, just before the reply suggestions and done. The chat UI shows
//   the cards in their own lists below the conversation (not inside the text), and saves untouched cards from the same chunks
//   either way — so the later timing is not noticeable.
// - If a single suggestion arrives when a suggestion of the other sort (node ↔ others) is already in the reply,
//   the call is rejected with PLAN_GUARD_ERROR: the model should redo everything as a plan. The already held card
//   is marked "in conflict".
// - If a plan is shown in the reply, held node cards (the plan has the node) and cards in conflict are dropped — they are never sent.
//   If there is no plan, the held cards are sent as usual, so a lone suggestion works as usual.
// - Without the guard (a client without "plan", or propose_plan not offered) everything is written directly.

/** The tool result when the guard rejects a call. */
export const PLAN_GUARD_ERROR =
  "a new sprint/area and other suggestions in the same reply must be ONE plan — the call was not run. Call " +
  "propose_plan with the node step first and then the steps that belong to it, e.g. for-each or move with value \"(1)\" " +
  "for the new sprint. Never use an existing sprint instead of the one to be created. The earlier " +
  "suggestion in this reply is replaced by the plan.";

type Role = "node" | "single";

const ROLES: Readonly<Record<string, Role>> = {
  propose_create_node: "node",
  propose_field_update: "single",
  propose_create_work_item: "single",
  propose_move_work_items: "single",
  propose_link: "single",
};

interface Held {
  role: Role;
  chunks: SseChunk[];
  conflict: boolean;
}

export class ProposalHold {
  private held: Held[] = [];
  private current: Held | null = null;

  constructor(
    private readonly active: boolean,
    private readonly out: (chunk: SseChunk) => void,
  ) {}

  /** Before a tool call: null = run it; otherwise the error the model should get (the call is not run). */
  begin(toolName: string): string | null {
    this.current = null;
    const role = this.active && Object.hasOwn(ROLES, toolName) ? ROLES[toolName] : null;
    if (!role) return null;
    const others = this.held.filter((h) => h.role !== role);
    if (others.length > 0) {
      for (const h of others) h.conflict = true;
      return PLAN_GUARD_ERROR;
    }
    this.current = { role, chunks: [], conflict: false };
    return null;
  }

  /** A suggestion card: held during a guarded call, otherwise sent directly. */
  write(chunk: SseChunk): void {
    if (this.current) this.current.chunks.push(chunk);
    else this.out(chunk);
  }

  /** After the tool call. */
  end(): void {
    if (this.current && this.current.chunks.length > 0) this.held.push(this.current);
    this.current = null;
  }

  /** The turn is done (or ends with an error): send held cards; with a plan, node cards and cards in conflict are dropped. */
  flush(planShown: boolean): void {
    this.end();
    for (const h of this.held) {
      if (planShown && (h.role === "node" || h.conflict)) continue;
      for (const c of h.chunks) this.out(c);
    }
    this.held = [];
  }
}
