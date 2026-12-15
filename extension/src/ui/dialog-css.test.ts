// @vitest-environment node
import { test, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const rule = (css: string, selector: string) => new RegExp(`${selector.replace(/\./g, "\\.")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

test("the dialogs' scroll container fills the iframe and scrolls itself (the host can give less space than requested)", () => {
  const scroll = rule(read("./styles.css"), ".dialog-scroll");
  expect(scroll).toContain("height: 100vh");
  expect(scroll).toContain("overflow-y: auto");
});

test("the dialogs' footer (Close etc.) stays at the bottom with an opaque background when the content scrolls", () => {
  for (const [file, selector] of [["../testquestions/questions.css", ".tq-foot"], ["../fieldresult/result.css", ".rd-foot"]]) {
    const foot = rule(read(file), selector);
    expect(foot, selector).toContain("position: sticky");
    expect(foot, selector).toContain("bottom: 0");
    expect(foot, selector).toContain("background: var(--dt-bg)");
  }
});

test("the Insights side panel fills the iframe; only the tab's content scrolls; the skeleton stays still with reduced motion"
, () => {
  const css = read("../insights/insights.css");
  expect(rule(css, ".insp")).toContain("height: 100vh");
  expect(rule(css, ".insp-scroll")).toContain("overflow-y: auto");
  expect(rule(css, ".insp-tab.is-on")).toContain("border-bottom-color: var(--dt-brand-line)");
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.ins-skel\s*\{\s*animation:\s*none;/);
  expect(css).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i);
});

test("the sidebar's info box (M3) uses the info tokens, which have the settings' info box values (contrast measured there)", () => {
  const insights = read("../insights/insights.css");
  const info = rule(insights, ".insp-info");
  expect(info).toContain("color: var(--dt-info-fg)");
  expect(info).toContain("background: var(--dt-info-bg)");
  const token = (css: string, name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1]?.replace(/var\(--(dt|ps)-/g, "var(--");
  const settings = read("../settings/project-settings.css");
  const styles = read("./styles.css");
  expect(token(styles, "dt-info-fg")).toBe(token(settings, "ps-info-fg"));
  expect(token(styles, "dt-info-bg")).toBe(token(settings, "ps-info-bg"));
});

test("a disabled sidebar tab (several work items) looks disabled, not like an ordinary inactive tab", () => {
  const css = read("../insights/insights.css");
  // The inactive tab already uses --dt-muted, so the colour alone doesn't tell them apart.
  expect(rule(css, '.insp-tab[aria-disabled="true"]'.replace(/[[\]"=]/g, "\\$&"))).toContain("opacity: 0.45");
});

test("the host dialogs paint ADO's dialog (callout) surface, not the page background, so no darker box shows inside", () => {
  const scroll = rule(read("./styles.css"), ".dialog-scroll");
  expect(scroll).toContain("--dt-bg: var(--callout-background-color, var(--background-color, white))");
  expect(scroll).toContain("background: var(--dt-bg)");
});

