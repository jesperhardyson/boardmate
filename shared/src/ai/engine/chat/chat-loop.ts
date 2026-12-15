import {
  MAX_CREATE_PROPOSALS_PER_TURN,
  type ClientFeature,
  type Outcome,
  type PathRef,
  type SseChunk,
  type WorkItemTypeAppearance,
} from "@boardmate/shared";
import type { ChatProvider, ChatMessage, ProviderReplay, ToolDefinition } from "../../chat-provider";
import { CHAT_TOOLS } from "./tools";
import { newSpotlightNonce, spotlight } from "./spotlight";
import { CHAT_TOOL_CLASSES } from "@boardmate/shared/src/chat-tool-names";
import {
  ANALYTICS_TOOL_NAMES,
} from "./tool-selection";
import type { ToolExecContext, ToolResult } from "./tool-common";
import { logError } from "../../log-sink";
import { classifyAiError, type AiFailure } from "../../error-message";
import { settleWithin } from "../settle-within";
import { createSuggestionFilter } from "./reply-suggestions";
import { cleanReplySuggestions } from "@boardmate/shared/src/reply-suggestions";
import { ProposalHold } from "./proposal-hold";
import { createGroundingFilter, groundingNote, idsFromConversation, idsFromToolCall, mentionedIds } from "./grounding";


import { MAX_CHARTS_PER_TURN, MAX_NODE_PROPOSALS_PER_TURN, MAX_REACH_PROPOSALS_PER_TURN } from "./chat-prompt";

export const MAX_TOOL_CALLS = 8;
/**
 * Tool rounds per turn: every round resends the whole prompt (system, tools, history, earlier results), so a
 * sixth round costs more than the first. After this many, one last round answers from what was fetched.
 */
export const MAX_TOOL_ROUNDS = 5;
/** Suggestion language in a final answer (the safety net): only first-person suggestions,
 * the prompt's "Suggested:" and requests for approval. Loose "review"/"approve"/"the suggestion" do not count —
 * they appear in work item summaries, titles and in "was created when you approved
 * the suggestion". \p{L} instead of \b, so letters outside ASCII also count as word characters. */
const PROPOSAL_LANGUAGE =
  /(?<!\p{L})(?:I(?: have|['’]ve)? (?:suggest|suggested|propose|proposed)|your approval|(?:approve|apply) the (?:suggestion|proposal|change|card)|review and (?:approve|apply)|suggested:)/iu;
/** A claimed change in a final answer ("I will assign", "I've updated"): the model cannot change anything itself,
 * only suggest. A small, conservative list of first-person phrasings. */
const ACTION_CLAIM =
  /(?<!\p{L})I(?:['’]ll| will)(?: now)? (?:assign|set|change|update)(?!\p{L})|(?<!\p{L})I(?:['’]ve| have)(?: now)? (?:assigned|set|changed|updated)(?!\p{L})/iu;
/** Sent instead of SAFETY_NET_NOTE when the answer claims a change but no suggestion tool was called. */
export const ACTION_CLAIM_NOTE =
  "Your previous answer said that you will make or have made a change, but you cannot change anything yourself and " +
  "no suggestion tool was called. If the user asked for the change, call the suggestion tool now (e.g. " +
  "propose_field_update) — the card is where the user approves it; otherwise correct the answer so that it does not claim a change.";
/** Sent as a separate turn when the final answer sounds like a suggestion but no suggestion
 * was made. User role: a system message mid-conversation breaks strict chat templates' alternation. */
/** Sent instead of those two when no suggestion tool is offered. */
export const READ_ONLY_CLAIM_NOTE =
  "Your previous answer offered or claimed a change, but you cannot change anything here. Correct the answer so that it does not offer or claim a change.";
export const SAFETY_NET_NOTE =
  "Your previous answer claimed that a suggestion exists, but no suggestion tool was called. Correct " +
  "the answer so that it does not claim that. Call a suggestion tool only if the user's latest " +
  "message explicitly asks for a change or a new work item.";
/** The tool result when a tool throws (network error or timeout against ADO):
 * the same "not responding" as adoFailure, so the model never says the work item is missing. */
const TOOL_THREW =
  "Azure DevOps is not responding right now — a temporary error, it does NOT mean the work item is missing; " +
  "ask the user to try again in a moment";
/** The tool result for calls over the cap; after that the model answers without tools. */
const TOOL_CAP_REACHED =
  "too many tool calls in this answer — the call was not run; answer based on what has already been fetched";
/** Longest time the first type appearance fetch in a turn may hold up the answer. */
export const TYPE_APPEARANCE_TIMEOUT_MS = 1500;

const TOOL_STATUS_TEXTS: Record<string, string> = {
  get_work_item: "Fetching the work item…",
  ask_user: "Preparing a few questions…",
  search_work_items: "Searching work items…",
  get_related_items: "Fetching related work items…",
  list_iterations: "Fetching sprints…",
  get_iteration_summary: "Summarizing the sprint…",
  list_areas: "Fetching areas…",
  run_saved_query: "Running saved query…",
  get_work_item_comments: "Reading comments…",
  get_work_item_history: "Reading the work item's history…",
  propose_field_update: "Preparing a suggestion…",
  propose_create_work_item: "Preparing a suggestion…",
  find_person: "Looking up person…",
  propose_move_work_items: "Preparing a suggestion…",
  propose_link: "Preparing a suggestion…",
  propose_create_node: "Preparing a suggestion…",
  propose_plan: "Preparing a plan…",
  search_docs: "Searching the documentation…",
  search_ado_docs: "Searching Microsoft's documentation…",
  get_ado_doc: "Reading Microsoft's documentation…",
  list_doc_sources: "Fetching the project's sources…",
  get_doc: "Reading the document…",
  list_pull_requests: "Fetching pull requests…",
  get_pull_request: "Reading the pull request…",
  get_pull_request_diff: "Reading the changes…",
  search_code: "Searching the code…",
  get_file: "Reading the file…",
  propose_comment: "Preparing a suggestion…",
  propose_artifact_link: "Preparing a suggestion…",
  get_sprint_capacity: "Checking the sprint's capacity…",
  list_test_plans: "Fetching test plans…",
  get_test_suites: "Fetching test suites…",
  list_test_cases: "Fetching test cases…",
  propose_add_test_cases_to_suite: "Preparing a suggestion…",
  propose_create_test_suite: "Preparing a suggestion…",
  list_builds: "Fetching builds…",
  get_build: "Reading the build…",
  get_build_test_failures: "Reading the failed tests…",
  get_build_log: "Reading the build log…",
  get_velocity: "Reading Analytics…",
  get_burndown: "Reading Analytics…",
  get_flow_metrics: "Reading Analytics…",
  propose_wiki_page: "Preparing a suggestion…",
  get_pull_request_threads: "Reading the pull request's comments…",
  search_commits: "Searching commits…",
  get_work_item_attachment: "Reading the attachment…",
};

/** Readable status line for a tool — never the raw tool name. */
export function toolStatusText(toolName: string): string {
  return Object.hasOwn(TOOL_STATUS_TEXTS, toolName) ? TOOL_STATUS_TEXTS[toolName] : "Working…";
}

export interface ChatLoopResult {
  outcome: Outcome;
  tokensIn: number;
  tokensOut: number;
  /** Input tokens served from the provider's prompt cache, summed over the rounds. */
  cachedIn: number;
  /** Model calls in the turn. */
  rounds: number;
  /** Called tools in order (unknown names as "unknown", a stats value — model text is never logged). */
  tools: string[];
  /** Sent field suggestions (proposal, field-append, field-tags), move/link suggestions and node suggestions. */
  proposals: number;
  /** Sent create suggestions. */
  createProposals: number;
  /** True if the safety net (suggestion language or a claimed change without a suggestion) gave an extra round. */
  safetyNet: boolean;
  /** True if the grounding check (ids no tool returned, chat/grounding.ts) gave an extra round. */
  groundingNet: boolean;
}

/** The type appearance as a map; empty, missing or invalid → null. */
function toAppearanceMap(
  list: WorkItemTypeAppearance[] | null | undefined,
): Map<string, WorkItemTypeAppearance> | null {
  return Array.isArray(list) && list.length > 0 ? new Map(list.map((a) => [a.name, a])) : null;
}

export async function runChatLoop(args: {
  provider: ChatProvider;
  messages: ChatMessage[];
  model: string;
  signal: AbortSignal;
  timeoutMs: number;
  maxToolCalls: number;
  executeTool: (name: string, argumentsJson: string, ctx: ToolExecContext) => Promise<ToolResult>;
  toolCtx: ToolExecContext;
  /** The tools offered to the model (selectChatTools). If missing: all CHAT_TOOLS. */
  tools?: ToolDefinition[];
  /** Features the client declared. The sources chunk is sent only if "sources" is present. */
  features?: ReadonlySet<ClientFeature>;
  write: (chunk: SseChunk) => void;
  /** An AI error as the failure the user sees. Default: classifyAiError. */
  classifyError?: (error: unknown) => AiFailure;
  /** The project's type appearance (icon/colors). Fetched lazily at the first refs, once per turn. */
  typeAppearance?: () => Promise<WorkItemTypeAppearance[]>;
  typeAppearanceTimeoutMs?: number;
  /** Already settled type appearance for the turn (the route's conversation note): a list
   * is used directly, null = timeout/error — the loop then does not wait a second time. */
  initialAppearance?: WorkItemTypeAppearance[] | null;
  /** All state names of a type (regardless of color) for state suggestions. If missing,
   * the type appearance's color map is used. */
  typeStates?: (type: string) => Promise<string[]>;
  /** The project's default team. Fetched lazily at the first iteration path, once
   * per turn, with the same time limit as the type appearance. */
  defaultTeam?: () => Promise<string | null>;
}): Promise<ChatLoopResult> {
  const messages = [...args.messages];
  const offeredTools = args.tools ?? CHAT_TOOLS;
  const knownToolNames = new Set(offeredTools.map((t) => t.name));
  // Spotlighting: one random nonce per request marks every read tool's result as untrusted Azure DevOps content.
  const spotlightNonce = newSpotlightNonce();
  const sentSourceKeys = new Set<string>();
  let tokensIn = 0;
  let tokensOut = 0;
  let cachedIn = 0;
  let rounds = 0;
  let toolCallCount = 0;
  // Debug data per turn — only known tool names and counts, never content.
  const tools: string[] = [];
  let proposals = 0;
  let safetyNet = false;
  let groundingNet = false;
  let createProposalCount = 0;
  let nodeProposalCount = 0;
  let reachProposalCount = 0;
  let chartCount = 0;
  let planCount = 0;
  // ask_user: at most one question card per turn; after it the turn ends (the model waits for the answers).
  let questionCount = 0;
  const finish = (outcome: Outcome): ChatLoopResult => ({
    outcome,
    tokensIn,
    tokensOut,
    cachedIn,
    rounds,
    tools,
    proposals,
    createProposals: createProposalCount,
    safetyNet,
    groundingNet,
  });
  if (args.signal.aborted) return finish("aborted");

  const sentRefIds = new Set<number>();
  // Work item cards: at most one per work item and answer (only clients with "item-card").
  const sentCardIds = new Set<number>();
  const sentTypeNames = new Set<string>();
  const sentPathKeys = new Set<string>();
  let teamLoaded = false;
  // undefined = not fetched yet; null = unavailable in this turn (error/timeout).
  let appearance: Map<string, WorkItemTypeAppearance> | null | undefined =
    args.initialAppearance === undefined ? undefined : toAppearanceMap(args.initialAppearance);

  /** The appearance for the turn. Must never fail the answer: error/timeout → null. */
  async function loadAppearance(): Promise<Map<string, WorkItemTypeAppearance> | null> {
    if (appearance !== undefined) return appearance;
    const load = args.typeAppearance;
    if (!load) return (appearance = null);
    let pending: Promise<WorkItemTypeAppearance[]>;
    try {
      pending = load();
    } catch (e) {
      logError("chat.ts: typeAppearance", e);
      return (appearance = null);
    }
    const list = await settleWithin(pending, args.typeAppearanceTimeoutMs ?? TYPE_APPEARANCE_TIMEOUT_MS);
    appearance = toAppearanceMap(list);
    return appearance;
  }

  /** Sends the type's appearance (if it exists and has not already been sent) — before
   * refs/suggestions, so that chips and cards get their icon right away. */
  function writeNewTypes(typeNames: readonly string[], looks: Map<string, WorkItemTypeAppearance>): void {
    const newTypes: WorkItemTypeAppearance[] = [];
    for (const name of typeNames) {
      const look = looks.get(name);
      if (look && !sentTypeNames.has(name)) {
        sentTypeNames.add(name);
        newTypes.push(look);
      }
    }
    if (newTypes.length > 0) args.write({ type: "types", types: newTypes });
  }

  /** The default team the first time an iteration path is sent in the turn,
   * otherwise null. Must never fail the answer: error/timeout → null (query link). */
  async function loadTeamOnce(paths: readonly PathRef[]): Promise<string | null> {
    if (teamLoaded || !args.defaultTeam || !paths.some((p) => p.kind === "iteration")) return null;
    teamLoaded = true;
    let pending: Promise<string | null>;
    try {
      pending = args.defaultTeam();
    } catch (e) {
      logError("chat.ts: defaultTeam", e);
      return null;
    }
    const team = await settleWithin(pending, args.typeAppearanceTimeoutMs ?? TYPE_APPEARANCE_TIMEOUT_MS);
    return typeof team === "string" && team !== "" ? team : null;
  }

  // The create suggestions' type and the state suggestions' state are validated against the same
  // (cached per turn) appearance.
  const baseToolCtx: ToolExecContext = args.typeAppearance
    ? {
        ...args.toolCtx,
        listWorkItemTypes: async () => [...((await loadAppearance())?.keys() ?? [])],
        listTypeStates:
          args.typeStates ?? (async (type) => Object.keys((await loadAppearance())?.get(type)?.states ?? {})),
      }
    : args.typeStates
      ? { ...args.toolCtx, listTypeStates: args.typeStates }
      : args.toolCtx;
  // Field suggestions read the target's ref only if it has not already been sent in the turn.
  // The work item card is built only for clients that show it (the role lookups cost ADO calls).
  const toolCtx: ToolExecContext = {
    ...baseToolCtx,
    needsRef: (id) => !sentRefIds.has(id),
    // Called during tool calls, after the grounded set below exists.
    isGrounded: (id) => isGrounded(id),
    ...(args.features?.has("item-card") ? { itemCards: true } : {}),
    ...(args.features?.has("list-card") ? { listCards: true } : {}),
  };
  // After the safety net: the new round's text is separated from the already streamed text by a blank line.
  let separateNextText = false;
  // The last streamed character and whether the current round has streamed anything: text from separate rounds
  // (before and after tool calls) is otherwise glued together ("instead?The").
  let streamedTail = "";
  let roundStreamed = false;
  // The grounding check (chat/grounding.ts): ids the answer may mention — the user's (and the conversation note's)
  // and those the tools return in this request. Ids a tool refused as another project's are never allowed (owner
  // decision 2026-10-27), even if the user wrote them. Ungrounded ids lose their # as they are streamed.
  const groundedIds = idsFromConversation(args.messages);
  const foreignIds = new Set<number>();
  const isGrounded = (id: number) => groundedIds.has(id) && !foreignIds.has(id);
  const groundingFilter = createGroundingFilter(isGrounded);
  // Everything the model wrote in this request (before the grounding filter): what the check reads.
  let answerText = "";
  // Cap reached: a last round without tools, so that the model answers based on what has already been fetched.
  let capReached = false;
  // Eval with real phrasings: the first call in the first model round (the same as the eval measures).
  // undefined = the first round is in progress; false = a name that was not offered (never sent, it is model text).
  let firstTool: string | null | false | undefined;
  // Reply suggestions (clients with "suggestions"): the suggestion lines are removed from each round's text, also from the text
  // that is sent back to the model and that the safety net reads. Only the last round's suggestions are sent.
  const wantsSuggestions = args.features?.has("suggestions") === true;
  // The plan guard (chat/proposal-hold.ts): single suggestion cards are held until the end of the turn, and node + another
  // suggestion in the same answer are rejected in favor of ONE plan. Only when the plan is actually offered.
  const hold = new ProposalHold(knownToolNames.has("propose_plan") && args.features?.has("plan") === true, args.write);

  try {
    for (;;) {
      let toolCallsRequested: { id: string; name: string; argumentsJson: string }[] | undefined;
      // The provider's own record of a tool round (Anthropic: thinking blocks with signatures), sent back unchanged.
      let replay: ProviderReplay | undefined;
      let roundText = "";
      // The round budget: after MAX_TOOL_ROUNDS tool rounds the model answers without calling more tools.
      if (rounds >= MAX_TOOL_ROUNDS) capReached = true;
      const finalRound = capReached;
      const filter = wantsSuggestions ? createSuggestionFilter() : null;
      const show = (shown: string) => {
        if (!shown) return;
        let sep = "";
        if (separateNextText) sep = "\n\n";
        else if (!roundStreamed && streamedTail !== "" && !/\s/u.test(streamedTail) && !/^\s/u.test(shown)) {
          // A new round's text right after the previous round's: a blank line after a finished sentence, otherwise a space.
          sep = /[.!?:…]/u.test(streamedTail) ? "\n\n" : " ";
        }
        args.write({ type: "delta", text: `${sep}${shown}` });
        separateNextText = false;
        roundStreamed = true;
        streamedTail = shown[shown.length - 1]!;
      };
      const emit = (text: string) => {
        if (!text) return;
        roundText += text;
        answerText += text;
        show(groundingFilter.push(text));
      };
      roundStreamed = false;

      rounds++;
      // The last round keeps the same tools (an identical prefix for the provider's prompt cache) but may not call them.
      for await (const c of args.provider.stream(messages, {
        model: args.model,
        signal: args.signal,
        timeoutMs: args.timeoutMs,
        tools: offeredTools,
        ...(finalRound ? { toolChoice: "none" as const } : {}),
      })) {
        if (args.signal.aborted) return finish("aborted");
        if (c.text) emit(filter ? filter.push(c.text) : c.text);
        if (c.toolCalls) toolCallsRequested = c.toolCalls;
        if (c.replay) replay = c.replay;
        if (c.done || c.toolCalls) {
          tokensIn += c.tokensIn ?? 0;
          tokensOut += c.tokensOut ?? 0;
          cachedIn += c.cachedIn ?? 0;
        }
      }
      // Aborted at the same moment the stream ended: nothing more is sent (neither text, suggestions nor done).
      if (args.signal.aborted) return finish("aborted");
      // Held-back text that did not become a suggestion line, then a reference the grounding filter held.
      if (filter) emit(filter.end());
      show(groundingFilter.end());

      if (firstTool === undefined) {
        const name = toolCallsRequested?.[0]?.name;
        firstTool = name === undefined ? null : knownToolNames.has(name) ? name : false;
      }

      if (!toolCallsRequested || toolCallsRequested.length === 0) {
        // Safety net: the final answer sounds like a suggestion, or claims a change, but no suggestion was made in
        // the turn → an extra round (at most one, and only if the budget allows one more
        // tool call). The deltas are streamed before we know whether the round has
        // tool calls, so text already shown stays and the new text is added after it.
        // The grounding check: ids that no tool returned (and the user did not write) → one corrective round
        // (at most one; the ids are already plain text on screen). Both notes go in the same extra round.
        const notes: string[] = [];
        if (!safetyNet && proposals === 0 && createProposalCount === 0 && toolCallCount < args.maxToolCalls) {
          const claim = PROPOSAL_LANGUAGE.test(roundText) ? SAFETY_NET_NOTE : ACTION_CLAIM.test(roundText) ? ACTION_CLAIM_NOTE : null;
          // Both notes ask for a suggestion tool, so they only apply when one is offered.
          const note = claim && !knownToolNames.has("propose_field_update") ? READ_ONLY_CLAIM_NOTE : claim;
          if (note) {
            safetyNet = true;
            notes.push(note);
          }
        }
        const ungrounded = groundingNet ? [] : mentionedIds(answerText).filter((id) => !groundedIds.has(id) && !foreignIds.has(id));
        if (ungrounded.length > 0) {
          groundingNet = true;
          notes.push(groundingNote(ungrounded));
        }
        if (notes.length > 0) {
          separateNextText = true;
          // An empty answer is left out: some servers reject an assistant message without content.
          if (roundText) messages.push({ role: "assistant", content: roundText });
          messages.push({ role: "user", content: notes.join("\n\n") });
          continue;
        }
        // Only when the answer completed and only to clients that save test questions (never arguments/results).
        // Not after the cap: the answer came from a forced round without tools (the eval does not measure that case).
        if (args.features?.has("eval-capture") && firstTool !== false && !capReached) {
          args.write({ type: "turn-tools", firstTool: firstTool ?? null });
        }
        // The reply suggestions last, before done (never on error or abort: then this line is not reached).
        hold.flush(planCount > 0);
        const suggestions = filter ? cleanReplySuggestions(filter.suggestions) : [];
        if (suggestions.length > 0) args.write({ type: "reply-suggestions", replySuggestions: suggestions });
        args.write({ type: "done" });
        return finish("ok");
      }

      // Tool calls even though the last round had no tools: give up in an understandable way.
      if (finalRound) {
        hold.flush(planCount > 0);
        args.write({
          type: "error",
          message: "too many tool calls in this turn — try rephrasing the question",
        });
        return finish("error");
      }

      messages.push({ role: "assistant", content: roundText, toolCalls: toolCallsRequested, ...(replay ? { replay } : {}) });

      for (const call of toolCallsRequested) {
        toolCallCount++;
        if (toolCallCount > args.maxToolCalls) {
          // Every tool call must get a response; the excess ones are not run.
          capReached = true;
          messages.push({ role: "tool", toolCallId: call.id, content: `Error: ${TOOL_CAP_REACHED}` });
          continue;
        }
        tools.push(knownToolNames.has(call.name) ? call.name : "unknown");
        const guarded = knownToolNames.has(call.name) ? hold.begin(call.name) : null;
        if (guarded) {
          messages.push({ role: "tool", toolCallId: call.id, content: `Error: ${guarded}` });
          continue;
        }
        args.write({ type: "status", text: toolStatusText(call.name) });
        let result: ToolResult;
        try {
          // Only offered tools are run: a name outside the list is unknown.
          result = knownToolNames.has(call.name)
            ? await args.executeTool(call.name, call.argumentsJson, toolCtx)
            : { ok: false, content: "unknown tool" };
        } catch (e) {
          // A thrown tool error (e.g. a network error against ADO) is downgraded
          // to an ordinary tool error that the model can handle, instead of killing
          // the whole chat turn.
          logError(`chat.ts: tool ${call.name}`, e);
          result = { ok: false, content: TOOL_THREW };
        }

        // Refs and paths before the cards, so that the card's chip (title) and
        // path links exist when the card is shown.
        // Refs come from executeTool (from the untruncated result) — content
        // is not parsed here, it may be truncated and therefore invalid JSON.
        if (result.ok && result.refs) {
          const fresh = result.refs.filter((r) => !sentRefIds.has(r.id));
          if (fresh.length > 0) {
            for (const r of fresh) sentRefIds.add(r.id);
            const looks = await loadAppearance();
            if (looks) writeNewTypes(fresh.map((r) => r.type), looks);
            if (args.signal.aborted) return finish("aborted");
            args.write({ type: "refs", refs: fresh });
          }
        }

        // The code card, only to clients with "code"; the work item list (wi-list) only to clients with
        // "list-card". Never model context.
        if (result.ok && result.codeCard && args.features?.has(result.codeCard.kind === "wi-list" ? "list-card" : "code")) {
          args.write({ type: "code-card", codeCard: result.codeCard });
        }

        // The work item card after refs (the chip exists then), once per work item and answer.
        if (result.ok && result.card && args.features?.has("item-card") && !sentCardIds.has(result.card.id)) {
          sentCardIds.add(result.card.id);
          args.write({ type: "item", item: result.card });
        }

        // Paths the same way: only new ones (kind + path) per turn.
        if (result.ok && result.paths) {
          const fresh = result.paths.filter((p) => !sentPathKeys.has(`${p.kind}:${p.path}`));
          if (fresh.length > 0) {
            for (const p of fresh) sentPathKeys.add(`${p.kind}:${p.path}`);
            const chunk: SseChunk = { type: "paths", paths: fresh };
            const team = await loadTeamOnce(fresh);
            if (args.signal.aborted) return finish("aborted");
            if (team) chunk.defaultTeam = team;
            args.write(chunk);
          }
        }

        // Sources only to clients that declared "sources" (otherwise they are ignored anyway).
        if (result.ok && result.sources && args.features?.has("sources")) {
          const fresh = result.sources.filter((src) => !sentSourceKeys.has(src.key));
          if (fresh.length > 0) {
            for (const src of fresh) sentSourceKeys.add(src.key);
            args.write({ type: "sources", sources: fresh });
          }
        }

        if (call.name === "propose_field_update" && result.ok && result.fieldProposal) {
          const { id, field, newValue, mode, allowed, displayName } = result.fieldProposal;
          // Each mode has its own chunk type: an older client that does not know
          // field-append/field-tags ignores it instead of writing
          // the addition as a replacement. New fields in proposal/field-append
          // are dropped by older clients (featureForField → null). An unknown mode
          // is never passed on.
          if (mode === "append") {
            hold.write({ type: "field-append", proposal: { workItemId: id, field, addition: newValue } });
            proposals++;
          } else if (mode === "replace") {
            hold.write({
              type: "proposal",
              proposal: {
                workItemId: id,
                field,
                newValue,
                ...(allowed ? { allowed } : {}),
                ...(displayName !== undefined ? { displayName } : {}),
              },
            });
            proposals++;
          } else if ((mode === "add" || mode === "remove") && field === "System.Tags") {
            hold.write({ type: "field-tags", proposal: { workItemId: id, tag: newValue, op: mode } });
            proposals++;
          }
        }

        if (call.name === "propose_create_work_item" && result.ok && result.createProposal) {
          if (createProposalCount >= MAX_CREATE_PROPOSALS_PER_TURN) {
            result = {
              ok: false,
              content: `at most ${MAX_CREATE_PROPOSALS_PER_TURN} create suggestions per turn — no further suggestion was shown`,
            };
          } else {
            createProposalCount++;
            const proposal = result.createProposal;
            const looks = await loadAppearance();
            if (looks) writeNewTypes([proposal.type], looks);
            if (args.signal.aborted) return finish("aborted");
            hold.write({ type: "create-proposal", createProposal: proposal });
          }
        }

        // Move and link cards after refs/paths, so that chips and
        // path links exist when the card is shown. Own chunk types: an older
        // client ignores them. Only from the right tool.
        if (call.name === "propose_move_work_items" && result.ok && result.moveProposal) {
          hold.write({ type: "move-proposal", moveProposal: result.moveProposal });
          proposals++;
        }
        if (call.name === "propose_link" && result.ok && result.linkProposal) {
          hold.write({ type: "link-proposal", linkProposal: result.linkProposal });
          proposals++;
        }
        // Custom fields: own chunk type, only to clients with "custom-fields" (an older client gets no card).
        if (call.name === "propose_field_update" && result.ok && result.customFieldProposal && args.features?.has("custom-fields")) {
          hold.write({ type: "field-proposal-v2", customFieldProposal: result.customFieldProposal });
          proposals++;
        }
        // Node cards only to clients with "create-node" (the tool is only offered to them).
        if (call.name === "propose_create_node" && result.ok && result.nodeProposal && args.features?.has("create-node")) {
          if (nodeProposalCount >= MAX_NODE_PROPOSALS_PER_TURN) {
            result = {
              ok: false,
              content: `at most ${MAX_NODE_PROPOSALS_PER_TURN} node suggestions per turn — no further suggestion was shown`,
            };
          } else {
            nodeProposalCount++;
            hold.write({ type: "node-proposal", nodeProposal: result.nodeProposal });
            proposals++;
          }
        }

        // Comments, artifact links and test plan suggestions: own chunk types, only to clients with "ado-reach" (the
        // tools are only offered to them), at most MAX_REACH_PROPOSALS_PER_TURN together.
        const reachChunk: SseChunk | null =
          !result.ok || !args.features?.has("ado-reach")
            ? null
            : call.name === "propose_comment" && result.commentProposal
              ? { type: "comment-proposal", commentProposal: result.commentProposal }
              : call.name === "propose_artifact_link" && result.artifactLinkProposal
                ? { type: "artifact-link-proposal", artifactLinkProposal: result.artifactLinkProposal }
                : call.name === "propose_add_test_cases_to_suite" && result.testCasesProposal
                  ? { type: "test-cases-proposal", testCasesProposal: result.testCasesProposal }
                  : call.name === "propose_create_test_suite" && result.testSuiteProposal
                    ? { type: "test-suite-proposal", testSuiteProposal: result.testSuiteProposal }
                    : null;
        // The wiki page card: its own chunk type, only to clients with "ado-insight"; counts with the reach cards.
        const wikiChunk: SseChunk | null =
          result.ok && args.features?.has("ado-insight") && call.name === "propose_wiki_page" && result.wikiPageProposal
            ? { type: "wiki-page-proposal", wikiPageProposal: result.wikiPageProposal }
            : null;
        const ownChunk = reachChunk ?? wikiChunk;
        if (ownChunk) {
          if (reachProposalCount >= MAX_REACH_PROPOSALS_PER_TURN) {
            result = { ok: false, content: `at most ${MAX_REACH_PROPOSALS_PER_TURN} such suggestions per turn — no further suggestion was shown` };
          } else {
            reachProposalCount++;
            hold.write(ownChunk);
            proposals++;
          }
        }
        // An Analytics chart (not a suggestion): only to "ado-insight" clients, at most MAX_CHARTS_PER_TURN; the result's
        // table stays the model's text either way.
        if (result.ok && result.chart && ANALYTICS_TOOL_NAMES.has(call.name) && args.features?.has("ado-insight") && chartCount < MAX_CHARTS_PER_TURN) {
          chartCount++;
          hold.write({ type: "analytics-chart", chart: result.chart });
        }

        // Plan cards only to clients with "plan" (the tool is only offered to them), at most one per turn.
        if (call.name === "propose_plan" && result.ok && result.planProposal && args.features?.has("plan")) {
          if (planCount >= 1) {
            result = { ok: false, content: "at most one plan per turn — no further suggestion was shown" };
          } else {
            planCount++;
            args.write({ type: "plan-proposal", planProposal: result.planProposal });
            proposals++;
          }
        }

        // The question card: only to clients with "ask-user" (the tool is only offered to them), at most one per turn.
        if (call.name === "ask_user" && result.ok && result.questionCard && args.features?.has("ask-user")) {
          if (questionCount >= 1) result = { ok: false, content: "at most one question card per turn — no further questions were shown" };
          else {
            questionCount++;
            args.write({ type: "question-card", questionCard: result.questionCard });
          }
        }

        hold.end();
        if (result.ok) for (const id of idsFromToolCall(call.argumentsJson, result.content, result.refs?.map((r) => r.id) ?? [])) groundedIds.add(id);
        for (const id of result.foreignIds ?? []) foreignIds.add(id);
        // A read tool's result is Azure DevOps content: between the nonce markers. A proposal's result and a tool error
        // are the engine's own text (an unclassified tool counts as a read).
        const fromAdo = result.ok && CHAT_TOOL_CLASSES[call.name] !== "proposal";
        messages.push({
          role: "tool",
          toolCallId: call.id,
          content: !result.ok ? `Error: ${result.content}` : fromAdo ? spotlight(result.content, spotlightNonce) : result.content,
        });
      }
      // A question card ends the turn: no further model round, the answers come as the next user message.
      if (questionCount > 0) {
        hold.flush(planCount > 0);
        args.write({ type: "done" });
        return finish("ok");
      }
    }
  } catch (e) {
    if (args.signal.aborted) return finish("aborted");
    logError("chat.ts: runChatLoop", e);
    hold.flush(planCount > 0);
    args.write({ type: "error", ...(args.classifyError ?? classifyAiError)(e) });
    return finish("error");
  }
}

