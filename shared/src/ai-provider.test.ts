import { test, expect } from "vitest";
import {
  AI_PROVIDER_KINDS,
  AI_PROVIDER_PRESETS,
  MAX_AI_MODEL_CHARS,
  checkAiModel,
} from "./ai-provider";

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

test("checkAiModel: a blank or whitespace model, a non-string or a model over 120 characters is rejected", () => {
  for (const model of ["", "   ", "gpt 4o", 5, undefined, "m".repeat(MAX_AI_MODEL_CHARS + 1)]) {
    const r = checkAiModel({ model });
    expect(r.ok, JSON.stringify(model)).toBe(false);
  }
  expect(checkAiModel({ model: "m".repeat(MAX_AI_MODEL_CHARS) }).ok).toBe(true);
  expect(checkAiModel({ model: "  gpt-4.1-mini " })).toEqual({ ok: true, model: "gpt-4.1-mini" });
  expect(checkAiModel(null).ok).toBe(false);
});
