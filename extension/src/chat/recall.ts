// ↑ recall in the composer (phase D): the user's earlier messages per project, the newest last. In sessionStorage like
// the chat itself (security rule 14: chat content never in localStorage), so the list dies with the tab. Every access is
// in try/catch: blocked storage just means no recall.

export const MAX_RECALL = 50;
const MAX_CHARS = 4000;

export const recallKey = (projectId: string) => `boardmate.recall.v1.${projectId}`;

export function readRecall(projectId: string): string[] {
  try {
    const list: unknown = JSON.parse(sessionStorage.getItem(recallKey(projectId)) ?? "[]");
    return Array.isArray(list) ? list.filter((s): s is string => typeof s === "string" && s.length <= MAX_CHARS).slice(-MAX_RECALL) : [];
  } catch {
    return [];
  }
}

export function pushRecall(projectId: string, text: string): void {
  try {
    const list = [...readRecall(projectId).filter((s) => s !== text), text.slice(0, MAX_CHARS)];
    sessionStorage.setItem(recallKey(projectId), JSON.stringify(list.slice(-MAX_RECALL)));
  } catch {
    // Blocked storage or a full quota: no recall.
  }
}
