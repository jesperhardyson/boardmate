// @vitest-environment node
import { test, expect } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./insights.css", import.meta.url), "utf8");
const insp = /(?:^|\n)\.insp\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

test("the sidebar paints ADO's panel (callout) surface, not the page background, so no darker box shows inside the panel", () => {
  // The host's panel is a callout (--callout-background-color, lighter than the page in dark theme); the page is --background-color.
  // Redefining --dt-bg on .insp carries the surface to everything inside (chat, cards, composer).
  expect(insp).toContain("--dt-bg: var(--callout-background-color, var(--background-color, white))");
  expect(insp).toContain("background: var(--dt-bg)");
});
