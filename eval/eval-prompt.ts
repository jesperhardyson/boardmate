import {
  ASK_USER_RULE,
  chatSystemBase,
  CODE_CARD_RULE,
  CODE_RULE,
  DOC_SOURCE_RULES,
  NODE_PROPOSAL_RULE,
  PLAN_RULE,
  SUGGESTIONS_RULE,
} from "@boardmate/shared/src/ai/engine/chat/chat-prompt";
import { insightsHelpRule } from "@boardmate/shared/src/ai/engine/insights/help-rule";
import type { InsightsHelp } from "@boardmate/shared/src/insights";

/** The eval run's system prompt: CHAT_TOOLS includes propose_create_node, propose_plan, list_fields and
 * the code tools, so the prompt is a client with "sources" (wiki, repo documentation and ADO help on), "create-node", "plan", "custom-fields" and "code" (code turned on).
 * The hub also announces "suggestions", so the reply-suggestions rule comes last as in the chat; it does not affect
 * the outcome, since only the first tool call is read. */
export function evalSystemPrompt(help?: Pick<InsightsHelp, "check" | "workItemId">): string {
  return [
    // A client without list-card/item-card: the plain list and item text stays (chatSystemBase, as in the route).
    chatSystemBase({ listFields: true, features: new Set() }),
    // CHAT_TOOLS has the documentation tools, so the source rules are included as for a client with "sources".
    DOC_SOURCE_RULES,
    NODE_PROPOSAL_RULE,
    PLAN_RULE,
    CODE_RULE,
    CODE_CARD_RULE,
    // CHAT_TOOLS has ask_user, so its rule is included as for a client with "ask-user".
    ASK_USER_RULE,
    // "Help me" in the Insights panel (the question's insightsHelp): before the reply suggestions, as in the chat route.
    help ? insightsHelpRule(help, { suggestions: true }) : "",
    SUGGESTIONS_RULE,
  ]
    .filter(Boolean)
    .join("\n");
}

export const EVAL_SYSTEM_PROMPT = evalSystemPrompt();
