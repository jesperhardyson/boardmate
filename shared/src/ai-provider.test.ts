import { test, expect } from "vitest";
import {
  AI_PROVIDER_KINDS,
  AI_PROVIDER_PRESETS,
  MAX_AI_KEY_CHARS,
  MAX_AI_MODEL_CHARS,
  checkAiModel,
  checkOrgAiConnectInput,
  type ConnectInputCheck,
} from "./ai-provider";

function fieldOf(r: ConnectInputCheck): string | undefined {
  return r.ok ? undefined : r.field;
}

const KEY = "sk-test";

test("checkOrgAiConnectInput accepts each preset with its default base URL", () => {
  for (const kind of AI_PROVIDER_KINDS) {
    const preset = AI_PROVIDER_PRESETS[kind];
    const r = checkOrgAiConnectInput({ provider: kind, baseUrl: preset.defaultBaseUrl ?? "https://llm.example.com/v1", apiKey: KEY });
    expect(r.ok).toBe(true);
  }
  // A fixed preset always gets its own address, whatever the client sends.
  const r = checkOrgAiConnectInput({ provider: "openai", baseUrl: "https://evil.example.com/v1", apiKey: KEY });
  expect(r).toEqual({ ok: true, value: { provider: "openai", baseUrl: "https://api.openai.com/v1", apiKey: KEY } });
  const missing = checkOrgAiConnectInput({ provider: "anthropic", apiKey: KEY });
  expect(missing.ok && missing.value.baseUrl).toBe("https://api.anthropic.com/v1");
});

test("the presets match the provider table", () => {
  expect(AI_PROVIDER_PRESETS["azure-openai"]).toMatchObject({ baseUrlEditable: true, auth: "api-key", supportsModelList: false, modelCatalog: "plain" });
  expect(AI_PROVIDER_PRESETS["azure-openai"].defaultBaseUrl).toBeUndefined();
  expect(AI_PROVIDER_PRESETS.anthropic).toMatchObject({ baseUrlEditable: false, auth: "bearer", supportsModelList: false, modelCatalog: "none" });
  expect(AI_PROVIDER_PRESETS.openrouter).toMatchObject({ defaultBaseUrl: "https://openrouter.ai/api/v1", supportsModelList: true, modelCatalog: "openrouter" });
  expect(AI_PROVIDER_PRESETS.openai).toMatchObject({ modelCatalog: "openai" });
  expect(AI_PROVIDER_PRESETS["openai-compatible"]).toMatchObject({ baseUrlEditable: true, auth: "bearer", supportsModelList: true, modelCatalog: "plain" });
  for (const kind of AI_PROVIDER_KINDS) expect(AI_PROVIDER_PRESETS[kind].kind).toBe(kind);
});

test("the recommended models are data: small, cheap and tool-capable defaults for the presets with known ids", () => {
  expect(AI_PROVIDER_PRESETS.openai.recommendedModel).toBe("gpt-4.1-mini");
  expect(AI_PROVIDER_PRESETS.openrouter.recommendedModel).toBe("openai/gpt-4.1-mini");
  expect(AI_PROVIDER_PRESETS.anthropic.recommendedModel).toBe("claude-haiku-4-5");
  // Azure deployment names and self-hosted services have no known ids.
  expect(AI_PROVIDER_PRESETS["azure-openai"].recommendedModel).toBeUndefined();
  expect(AI_PROVIDER_PRESETS["openai-compatible"].recommendedModel).toBeUndefined();
  for (const kind of AI_PROVIDER_KINDS) {
    const m = AI_PROVIDER_PRESETS[kind].recommendedModel;
    if (m) expect(checkAiModel({ model: m })).toEqual({ ok: true, model: m });
  }
});

test("trims the base URL and the key", () => {
  const r = checkOrgAiConnectInput({ provider: "openai-compatible", baseUrl: "  https://llm.example.com/v1  ", apiKey: " sk-1 " });
  expect(r).toEqual({ ok: true, value: { provider: "openai-compatible", baseUrl: "https://llm.example.com/v1", apiKey: "sk-1" } });
});

test("connecting always needs a key", () => {
  for (const apiKey of [undefined, null, "", "   "]) {
    expect(fieldOf(checkOrgAiConnectInput({ provider: "openai", apiKey }))).toBe("apiKey");
  }
});

test("rejects an unknown provider and a key with whitespace, a non-string key or a key over 1000 characters", () => {
  const base = { provider: "openai", apiKey: KEY };
  expect(fieldOf(checkOrgAiConnectInput({ ...base, provider: "bedrock" }))).toBe("provider");
  expect(fieldOf(checkOrgAiConnectInput({ ...base, provider: undefined }))).toBe("provider");
  expect(fieldOf(checkOrgAiConnectInput({ ...base, apiKey: "sk-ab cd" }))).toBe("apiKey");
  expect(fieldOf(checkOrgAiConnectInput({ ...base, apiKey: "sk-ab\ncd" }))).toBe("apiKey");
  expect(fieldOf(checkOrgAiConnectInput({ ...base, apiKey: 42 }))).toBe("apiKey");
  expect(fieldOf(checkOrgAiConnectInput({ ...base, apiKey: "k".repeat(MAX_AI_KEY_CHARS + 1) }))).toBe("apiKey");
  expect(checkOrgAiConnectInput({ ...base, apiKey: "k".repeat(MAX_AI_KEY_CHARS) }).ok).toBe(true);
  expect(fieldOf(checkOrgAiConnectInput(null))).toBe("provider");
  expect(fieldOf(checkOrgAiConnectInput("x"))).toBe("provider");
});

test("checkAiModel: a blank or whitespace model, a non-string or a model over 120 characters is rejected", () => {
  for (const model of ["", "   ", "gpt 4o", 5, undefined, "m".repeat(MAX_AI_MODEL_CHARS + 1)]) {
    const r = checkAiModel({ model });
    expect(r.ok, JSON.stringify(model)).toBe(false);
  }
  expect(checkAiModel({ model: "m".repeat(MAX_AI_MODEL_CHARS) }).ok).toBe(true);
  expect(checkAiModel({ model: "  gpt-4.1-mini " })).toEqual({ ok: true, model: "gpt-4.1-mini" });
  expect(checkAiModel(null).ok).toBe(false);
});

test("azure-openai and openai-compatible require a base URL", () => {
  for (const provider of ["azure-openai", "openai-compatible"]) {
    expect(fieldOf(checkOrgAiConnectInput({ provider, apiKey: KEY }))).toBe("baseUrl");
    expect(fieldOf(checkOrgAiConnectInput({ provider, apiKey: KEY, baseUrl: "  " }))).toBe("baseUrl");
    expect(fieldOf(checkOrgAiConnectInput({ provider, apiKey: KEY, baseUrl: "https://a b.example.com" }))).toBe("baseUrl");
    expect(fieldOf(checkOrgAiConnectInput({ provider, apiKey: KEY, baseUrl: `https://${"a".repeat(2100)}.com` }))).toBe("baseUrl");
  }
});

test("error messages never echo the key", () => {
  const r = checkOrgAiConnectInput({ provider: "openai", apiKey: "sk-secret value" });
  expect(r.ok).toBe(false);
  expect(JSON.stringify(r)).not.toContain("sk-secret");
});

test("the key must be printable ASCII: a control character or a non-Latin-1 character is rejected with field apiKey", () => {
  for (const apiKey of ["sk-ab\u0007cd", "sk-ab\u007fcd", "sk-ключ", "sk-ab–cd"]) {
    const r = checkOrgAiConnectInput({ provider: "openai", apiKey });
    expect(r.ok, JSON.stringify(apiKey)).toBe(false);
    if (!r.ok) {
      expect(r.field).toBe("apiKey");
      expect(r.error).toMatch(/printable ASCII/i);
      expect(r.error).not.toContain(apiKey);
    }
  }
  expect(checkOrgAiConnectInput({ provider: "openai", apiKey: "sk-AZaz09!~_-.:/+=" }).ok).toBe(true);
});
