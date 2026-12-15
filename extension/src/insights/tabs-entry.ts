// The sidebar's tabs in ONE lazy chunk: Chat, Insights and Break down share many modules (clients, notices, the
// markdown preview), and separate lazy tabs made esbuild split those into many small chunks (≈ +3 KB gzip).
// Loaded when the first tab opens; the sidebar's startup script is only the shell (header, tabs, the project check).
export { ConnectedPanelChat, preloadChatText } from "./panel-chat-entry";
export { ConnectedInsights } from "./insights-entry";
export { ConnectedBreakdown } from "./breakdown-entry";
