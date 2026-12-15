// The organization's own AI service: provider kinds, presets and input validation for the extension's
// "AI provider" panel. No network here.
import type { AiErrorCode } from "./ai-error";

export const AI_PROVIDER_KINDS = ["openai", "azure-openai", "anthropic", "openrouter", "openai-compatible"] as const;
export type AiProviderKind = (typeof AI_PROVIDER_KINDS)[number];

export interface AiProviderPreset {
  kind: AiProviderKind;
  /** The fixed (or suggested) base URL. Missing = the admin enters it. */
  defaultBaseUrl?: string;
  baseUrlEditable: boolean;
  /** "bearer" = `Authorization: Bearer <key>`, "api-key" = `api-key: <key>` (Azure OpenAI). */
  auth: "bearer" | "api-key";
  /** Can the AI status check read `/models` to see that the chosen model exists? */
  supportsModelList: boolean;
  /**
   * How the panel's model list is read from `GET {baseUrl}/models`: "openai" keeps chat models only, "openrouter" keeps
   * models that support tools, "plain" lists what the service returns (free text is always allowed), "none" = no list
   * (free text only).
   */
  modelCatalog: "openai" | "openrouter" | "plain" | "none";
  /** A small, cheap, tool-capable default, marked "Recommended" when the service lists it. Missing = no known id. */
  recommendedModel?: string;
}

export const AI_PROVIDER_PRESETS: Readonly<Record<AiProviderKind, AiProviderPreset>> = Object.freeze({
  openai: {
    kind: "openai",
    defaultBaseUrl: "https://api.openai.com/v1",
    baseUrlEditable: false,
    auth: "bearer",
    supportsModelList: true,
    modelCatalog: "openai",
    recommendedModel: "gpt-4.1-mini",
  },
  "azure-openai": { kind: "azure-openai", baseUrlEditable: true, auth: "api-key", supportsModelList: false, modelCatalog: "plain" },
  // Anthropic's OpenAI compatibility layer documents chat completions only, so there is no model list.
  anthropic: {
    kind: "anthropic",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    baseUrlEditable: false,
    auth: "bearer",
    supportsModelList: false,
    modelCatalog: "none",
    recommendedModel: "claude-haiku-4-5",
  },
  openrouter: {
    kind: "openrouter",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    baseUrlEditable: false,
    auth: "bearer",
    supportsModelList: true,
    modelCatalog: "openrouter",
    recommendedModel: "openai/gpt-4.1-mini",
  },
  // The organization's own server (Ollama, vLLM, LiteLLM …), personal or shared. In the extension the key is optional and
  // the address may be http:// for localhost only (extension/src/ai-connection/connection.ts).
  "openai-compatible": { kind: "openai-compatible", baseUrlEditable: true, auth: "bearer", supportsModelList: true, modelCatalog: "plain" },
});

/** Address errors from an endpoint check (in addition to the AI error codes). */
export type AiEndpointErrorCode = "endpoint-invalid" | "endpoint-not-https" | "endpoint-blocked" | "endpoint-unreachable";

/** What the panel sends to connect (step 1). The key is always required. */
export interface OrgAiConnectInput {
  provider: AiProviderKind;
  baseUrl: string;
  apiKey: string;
}

/** What GET /org/ai-provider returns. Never contains the key or any part of it. */
export type OrgAiConfigView =
  | { configured: false }
  | {
      configured: true;
      provider: AiProviderKind;
      baseUrl: string;
      /** "" = connected, but no model chosen yet (step 2): AI features stay off until one is chosen. */
      model: string;
      keySet: true;
      /** false = the saved key can't be decrypted; an administrator needs to enter it again. */
      keyReadable: boolean;
      updatedAt: string;
      lastTest?: { at: string; ok: boolean; code?: string };
    };

export interface AiTestResult {
  ok: boolean;
  latencyMs?: number;
  code?: AiErrorCode | AiEndpointErrorCode;
  message: string;
}

/** A model the panel can offer. `recommended`: the preset's default, listed first. */
export interface AiModelOption {
  id: string;
  label?: string;
  recommended?: boolean;
}

/** GET /org/ai-provider/models. "unsupported" = no list for this service: the panel asks for free text. */
export interface AiModelList {
  models: AiModelOption[];
  source: "listed" | "unsupported";
}

/** POST /org/ai-provider/connect: on success the view (and the model list, when the service listed it). */
export type AiConnectResult =
  | { connected: true; view: Extract<OrgAiConfigView, { configured: true }>; models?: AiModelOption[] }
  | { connected: false; result: AiTestResult };

/** POST /org/ai-provider/model: the test with chat and tools; the model is saved only when it passed. */
export interface AiModelChoiceResult {
  result: AiTestResult;
  view: OrgAiConfigView;
}

export type ConnectInputCheck =
  | { ok: true; value: OrgAiConnectInput }
  | { ok: false; field: "provider" | "baseUrl" | "apiKey"; error: string };

export type ModelCheck = { ok: true; model: string } | { ok: false; field: "model"; error: string };

export const MAX_AI_MODEL_CHARS = 120;
export const MAX_AI_KEY_CHARS = 1000;
/** A generous cap; this is not a full address validation. */
export const MAX_AI_BASE_URL_CHARS = 2048;

export function isAiProviderKind(x: unknown): x is AiProviderKind {
  return typeof x === "string" && (AI_PROVIDER_KINDS as readonly string[]).includes(x);
}

const WHITESPACE = /\s/;
/** Printable ASCII only (0x21–0x7e): a key goes into an HTTP header, so control and non-Latin-1 characters would break it. */
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;

/**
 * Validates the connect input: a known provider, a fixed base URL filled from the preset (the client's value is
 * ignored), trimmed values and a key without whitespace. The key is always required. No network calls.
 */
export function checkOrgAiConnectInput(x: unknown): ConnectInputCheck {
  const o = typeof x === "object" && x !== null ? (x as Record<string, unknown>) : {};
  if (!isAiProviderKind(o.provider)) return { ok: false, field: "provider", error: "Choose an AI provider." };
  const preset = AI_PROVIDER_PRESETS[o.provider];

  let baseUrl: string;
  if (!preset.baseUrlEditable && preset.defaultBaseUrl) {
    baseUrl = preset.defaultBaseUrl;
  } else {
    baseUrl = typeof o.baseUrl === "string" ? o.baseUrl.trim() : "";
    if (!baseUrl) return { ok: false, field: "baseUrl", error: "Enter the address of the AI service." };
    if (WHITESPACE.test(baseUrl) || baseUrl.length > MAX_AI_BASE_URL_CHARS) {
      return { ok: false, field: "baseUrl", error: "The address isn't valid." };
    }
  }

  if (o.apiKey !== undefined && o.apiKey !== null && typeof o.apiKey !== "string") {
    return { ok: false, field: "apiKey", error: "The API key isn't valid." };
  }
  const apiKey = typeof o.apiKey === "string" ? o.apiKey.trim() : "";
  if (!apiKey) return { ok: false, field: "apiKey", error: "Enter the API key." };
  if (WHITESPACE.test(apiKey)) return { ok: false, field: "apiKey", error: "The API key can't contain spaces." };
  if (!PRINTABLE_ASCII.test(apiKey)) {
    return { ok: false, field: "apiKey", error: "The API key can only contain printable ASCII characters (letters, digits and symbols)." };
  }
  if (apiKey.length > MAX_AI_KEY_CHARS) {
    return { ok: false, field: "apiKey", error: `The API key can be at most ${MAX_AI_KEY_CHARS} characters.` };
  }
  return { ok: true, value: { provider: o.provider, baseUrl, apiKey } };
}

/** Validates the model choice (step 2): `{ model }`, trimmed, non-blank, no whitespace, at most 120 characters. */
export function checkAiModel(x: unknown): ModelCheck {
  const raw = typeof x === "object" && x !== null ? (x as Record<string, unknown>).model : undefined;
  const model = typeof raw === "string" ? raw.trim() : "";
  if (!model) return { ok: false, field: "model", error: "Choose or enter a model." };
  if (WHITESPACE.test(model)) return { ok: false, field: "model", error: "The model can't contain spaces." };
  if (model.length > MAX_AI_MODEL_CHARS) {
    return { ok: false, field: "model", error: `The model can be at most ${MAX_AI_MODEL_CHARS} characters.` };
  }
  return { ok: true, model };
}
