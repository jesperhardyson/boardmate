import type { PersonRef, WorkItemRef } from "@boardmate/shared";
import { findPeopleSuggestions, findWorkItemSuggestions, SuggestionsFailed, type ToolExec } from "@boardmate/shared/src/ai/engine/chat/suggest";
import { executeTool } from "@boardmate/shared/src/ai/engine/chat/tools";
import { LOCAL_CHAT_TOOL_NAMES } from "./local-chat";
import { localToolContext, type LocalSession } from "./local-tools";

// The chat input's # and @ suggestions from Azure DevOps in the browser, with the same tools and
// project scoping as the local chat.

export interface LocalSuggestDeps {
  getToken: () => Promise<string>;
  org: { id: string; name: string };
  user: LocalSession["user"];
  projectId: string;
  projectName?: string;
  fetchFn?: typeof fetch;
}

export function localSuggestions(deps: LocalSuggestDeps): {
  suggestWorkItems: (q: string) => Promise<WorkItemRef[]>;
  suggestPeople: (q: string) => Promise<PersonRef[]>;
} {
  /** A fresh token and context per call; a failed token or an invalid organization name makes no call. */
  const exec = async (): Promise<ToolExec> => {
    try {
      const token = await deps.getToken();
      const ctx = localToolContext({ token, orgName: deps.org.name, orgId: deps.org.id, user: deps.user }, deps.projectId, {
        ...(deps.projectName ? { projectName: deps.projectName } : {}),
        ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
      });
      return (name, args) => (LOCAL_CHAT_TOOL_NAMES.has(name) ? executeTool(name, args, ctx) : Promise.resolve({ ok: false, content: `Unknown tool: ${name}` }));
    } catch {
      throw new SuggestionsFailed();
    }
  };
  return {
    suggestWorkItems: async (q) => findWorkItemSuggestions(q, await exec()),
    suggestPeople: async (q) => findPeopleSuggestions(q, await exec()),
  };
}
