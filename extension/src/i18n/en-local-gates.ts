// What a feature shows when the user declined the AI setting. Only the features' lazy chunks carry it.
import { localize } from "./localize";
export const LOCAL_GATES = /* @__PURE__ */ localize("local-gates", "LOCAL_GATES", {
  insightsOff: "Insights stays off until you confirm the AI setting. Reload the page to see the setting again.",
  breakdownOff: "Break down stays off until you confirm the AI setting. Reload the page to see the setting again.",
} as const);
