// @vitest-environment node
import { test, expect } from "vitest";
import { readFileSync } from "node:fs";

// The insight cards (charts, wiki diff) follow the theme in light and dark: colors only via tokens.
test("insight-card.css uses theme tokens only — no raw hex, rgb or named colors", () => {
  const css = readFileSync(new URL("./insight-card.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  expect(css).not.toMatch(/\brgba?\(|\bhsla?\(/i);
  for (const [, prop, value] of css.matchAll(/(color|fill|stroke|background):\s*([^;]+);/g)) {
    expect(value, prop).toMatch(/^(var\(--dt-[\w-]+\)|none|currentColor)$/);
  }
});
