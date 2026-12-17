// The AI connection panel and the confirmation card. Lazy: only these chunks carry the strings.
import { localize } from "./localize";
export const CONNECTION = /* @__PURE__ */ localize("connection", "CONNECTION", {
  title: "AI connection",
  intro: "Choose how this organization reaches its AI service. Boardmate has no server of its own for this and never sees your key or your content.",
  personalTitle: "Your AI key",
  personalIntro: "Your own key, for your own use. It's stored in Azure DevOps under your account, and your content goes straight from your browser to the AI service.",
  modes: {
    personal: { name: "Personal keys", description: "Each person adds their own key. Nothing to set up here.", setup: "Setup: None", readers: "Can read the key: Only that person" },
    shared: { name: "Shared key", description: "One setting for everyone, saved here once. Personal keys aren't used while it's saved.", setup: "Setup: None", readers: "Can read the setting and any key: Everyone using Boardmate" },
  },
  risk: "Everyone who can use Boardmate here can read this setting, and any key, with their browser's developer tools, and can change it. If you use a key, make one only for Boardmate and set a spending limit at the provider.",
  note: "When this setting changes, each person confirms it once before anything more is sent.",
  provider: "Provider",
  model: "Model",
  address: "Address",
  apiKey: "API key",
  apiKeyOptional: "API key (optional)",
  saved: "A key is saved. Enter a new key to replace it.",
  save: "Save",
  remove: "Remove key",
  /** For a saved setting without a key (your own AI server may need none). */
  removeSetting: "Remove setting",
  changeKey: "Change key",
  back: "Back",
  didSave: "Saved.",
  didRemove: "The key is removed. Also revoke it at the provider.",
  didRemoveSetting: "The setting is removed.",
  keyAgain: "Enter the key again for the new address.",
  invalid: "Enter a model and a key (your own server may not need one). An address must start with https://, or http:// for localhost, and hold no password.",
  saveFailed: "The key couldn't be saved. Check that you may change this setting, and try again.",
  conflict: "Someone else changed the shared setting while you were editing. Reload the page to see it, then save again.",
  removeFailed: "The setting couldn't be removed. Try again.",
  readFailed: "The AI connection couldn't be read, so nothing can be changed right now. Reload the page to try again.",
  providers: { openai: "OpenAI", openrouter: "OpenRouter", "azure-openai": "Azure OpenAI", "openai-compatible": "OpenAI-compatible service", anthropic: "Anthropic" },
  sentWith: {
    personal: "Content is sent to {provider} with your personal key.",
    shared: "Content is sent to {provider} with the organization's shared key.",
    /** Your own AI server may need no key. */
    noKey: {
      personal: "Content is sent to {provider} without a key (your personal setting).",
      shared: "Content is sent to {provider} without a key (the organization's shared setting).",
    },
  },
  chatOff: "Boardmate's chat stays off until you confirm the AI setting. Reload the page to see the setting again.",
  contextFailed: "The project's settings couldn't be read, so nothing was sent. Try again.",
  previewNeedsConnection: "Nothing was sent: you have no AI connection to use yet. Add your key or confirm the organization's AI setting in Boardmate in Boards, then run the test again.",
  /** What a provider's 401 and 403 mean for the key in use. */
  rejected: {
    personal: {
      401: "The AI service didn't accept your key. It may be wrong, expired or removed. Use Change key to replace it.",
      403: "The AI service refused the request with your key. The key may not be allowed to use this model. Use Change key to replace it.",
    },
    shared: {
      401: "The AI service didn't accept the organization's shared key. It may be wrong, expired or removed. Ask your administrator to replace it.",
      403: "The AI service refused the request with the organization's shared key. The key may not be allowed to use this model. Ask your administrator to check it.",
    },
  },
  /** An AI error by its code (AiFailure.code); the same English as shared/src/ai/error-message.ts, which a test checks. */
  failed: {
    "ai-unavailable": "The AI service can't be reached right now. Try again in a moment.",
    "ai-overloaded": "The AI service is temporarily overloaded. Try again in a moment.",
    "ai-timeout": "The AI service didn't respond in time. Try again, or ask a shorter question.",
    "ai-configuration": "The AI service rejected the request (key or permissions). Contact your administrator.",
    "ai-quota":
      "The AI service isn't accepting more requests right now: the quota or credits have run out. Contact your administrator.",
    "ai-model": "The model isn't available in the AI service. Contact your administrator.",
    "ai-too-long": "The question and conversation are too long for the model. Start a new conversation or shorten your question.",
    "ai-interrupted": "The answer was cut off because the AI service stopped responding. Try again.",
    "ai-error": "Something went wrong while generating. Try again.",
    "ai-not-configured":
      "Set up the AI connection: add your own key, or ask an organization administrator to share one in Organization settings → Boardmate → AI connection.",
    overloadedIn: "The AI service is temporarily overloaded. Try again in {n} seconds.",
  },
  /** A 401 or 403 when no key was sent: the server wants one. */
  needsKey: {
    personal: "The AI server needs a key, and none is saved. Add a key with Change key.",
    shared: "The AI server needs a key, and the organization's shared setting has none. Ask your administrator to add one.",
  },
  confirm: {
    changedTitle: "The AI setting has changed",
    firstTitle: "Confirm the AI setting",
    changedBody: "Nothing has been sent yet. Your organization's AI setting is different from the one you last confirmed.",
    firstBody: "Nothing has been sent yet. Your organization has a shared AI setting, and your content will go to this provider.",
    advice: "Boardmate can't show who changed it. If you didn't expect this, ask your administrator before you continue.",
    firstAdvice: "Anyone using Boardmate here can change this setting. If you didn't expect it, ask your administrator before you continue.",
    provider: "Provider",
    model: "Model",
    key: "API key",
    address: "Address",
    keyNone: "No key",
    keyValue: "Not the key you last confirmed",
    keyNew: "The organization's shared key",
    changed: "Changed",
    unchanged: "Unchanged",
    accept: "Use this setting and send",
    reject: "Don't send",
  },
} as const);
