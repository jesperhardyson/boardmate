import type { SseChunk, WorkItemRef } from "@boardmate/shared";
import type { PromptPreview } from "@boardmate/shared/src/ai/engine/prompts/prompt-preview";
import type { StoredPromptTemplate } from "../prompts/template-store";

// The template editor's test run, with the engine in a lazy chunk (the settings pages' startup scripts
// stay as they are). Small enough to sit in the pages' entries.

const host = () => import("./local-settings-host");

export function localTrialRun(projectId: string) {
  return {
    onPreview: async (t: StoredPromptTemplate, id: number): Promise<PromptPreview> => (await host()).trialRun(projectId).onPreview(t, id),
    onPreviewRun: (t: StoredPromptTemplate, id: number, signal: AbortSignal): AsyncIterable<SseChunk> => ({
      async *[Symbol.asyncIterator]() {
        yield* (await host()).trialRun(projectId).onPreviewRun(t, id, signal);
      },
    }),
    suggestWorkItems: async (q: string): Promise<WorkItemRef[]> => (await host()).trialRun(projectId).suggestWorkItems(q),
    recentWorkItems: async (): Promise<WorkItemRef[]> => (await host()).trialRun(projectId).recentWorkItems(),
  };
}
