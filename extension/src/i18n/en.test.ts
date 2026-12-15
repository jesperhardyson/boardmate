import { test, expect } from "vitest";
import { t } from "./en";

test("the disclaimer mentions AI-generated and verifying", () => {
  const d = t("ai.disclaimer");
  expect(d).toContain("AI-generated");
  expect(d.toLowerCase()).toContain("verify");
});

test("t returns the English string for a known key", () => {
  expect(t("preview.approve")).toBe("Apply");
});

test("the field panel's context badge has the same text and tooltip as the chat", async () => {
  const chat = await import("./en-chat");
  expect(t("context.active")).toBe(chat.t("chat.contextActive"));
  expect(t("context.activeTitle")).toBe(chat.t("chat.contextActiveTitle"));
});
