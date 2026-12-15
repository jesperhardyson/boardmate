import { test, expect } from "vitest";
import { modelDisplayName } from "./model-names";

test("common model IDs get readable names, with or without a provider prefix", () => {
  expect(modelDisplayName("gpt-4o-mini")).toBe("GPT-4o mini");
  expect(modelDisplayName("openai/gpt-4o-mini")).toBe("GPT-4o mini");
  expect(modelDisplayName("gpt-4o")).toBe("GPT-4o");
  expect(modelDisplayName("gpt-4.1")).toBe("GPT-4.1");
  expect(modelDisplayName("openai/gpt-4.1")).toBe("GPT-4.1");
  expect(modelDisplayName("gpt-4.1-mini")).toBe("GPT-4.1 mini");
  expect(modelDisplayName("gpt-4.1-nano")).toBe("GPT-4.1 nano");
  expect(modelDisplayName("anthropic/claude-3-5-haiku-latest")).toBe("Claude Haiku");
  expect(modelDisplayName("claude-sonnet-4-5")).toBe("Claude Sonnet");
  expect(modelDisplayName("claude-opus-4-1")).toBe("Claude Opus");
});

test("more specific names win over the general ones (first match)", () => {
  expect(modelDisplayName("GPT-4o-mini-2024-07-18")).toBe("GPT-4o mini");
  expect(modelDisplayName("gpt-4.1-mini-2025-04-14")).toBe("GPT-4.1 mini");
});

test("an unknown ID is shown as is, without the provider prefix before the last slash", () => {
  expect(modelDisplayName("meta/llama-3-70b")).toBe("llama-3-70b");
  expect(modelDisplayName("custom-model")).toBe("custom-model");
  expect(modelDisplayName("mistral-large-latest")).toBe("mistral-large-latest");
});
