// @vitest-environment node
import { test, expect } from "vitest";
import { readFileSync } from "node:fs";

// S2/S4: the status pills (ok / neutral / attention), the info box and the accent (selected toggle pills) share tokens on .ps-page. Each token mixes a hue
// with the theme's background or text color (like ui/styles.css), so the light theme gives the approved values and
// the dark theme keeps 4.5:1.

const css = readFileSync(new URL("./project-settings.css", import.meta.url), "utf8");

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (rgb: number[]) => {
  const l = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * l(rgb[0]!) + 0.7152 * l(rgb[1]!) + 0.0722 * l(rgb[2]!);
};
const contrast = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const mix = (a: number[], b: number[], p: number) => a.map((v, i) => v * p + b[i]! * (1 - p));

/** --name: color-mix(in srgb, #hue p%, var(--dt-bg|--dt-fg)); → the hue, the share and what it mixes with. */
function token(name: string): { hue: number[]; p: number; base: "bg" | "fg" } {
  const m = new RegExp(`--${name}:\\s*color-mix\\(in srgb, (#[0-9a-f]{6}) (\\d+)%, var\\(--dt-(bg|fg)\\)\\);`, "i").exec(css);
  expect(m, name).not.toBeNull();
  return { hue: hex(m![1]!), p: Number(m![2]) / 100, base: m![3] as "bg" | "fg" };
}

const LIGHT = { bg: hex("#ffffff"), fg: hex("#1f1f1f") };
const DARKS = [
  { bg: hex("#1e1e1e"), fg: hex("#dedede") },
  { bg: hex("#1e1e1e"), fg: hex("#ffffff") },
];
const resolve = (t: ReturnType<typeof token>, theme: { bg: number[]; fg: number[] }) => mix(t.hue, theme[t.base], t.p);

const TONES: [string, string, string][] = [
  ["ok", "#e3f3ee", "#0f6b47"],
  ["neutral", "#f1f3f2", "#5d6765"],
  ["attention", "#fdf0e3", "#8a4b12"],
  ["info", "#f2f5f8", "#34465a"],
  // The accent on toggle pills and links (S6–S8): --bm-accent-soft / --bm-accent.
  ["accent", "#e7f0ef", "#0f5e5a"],
];

test.each(TONES)("the %s tone gives the approved colors in light theme and 4.5:1 in both themes", (name, bg, fg) => {
  const b = token(`ps-${name}-bg`);
  const f = token(`ps-${name}-fg`);
  expect(b.base).toBe("bg");
  expect(f.base).toBe("fg");
  const lb = resolve(b, LIGHT);
  const lf = resolve(f, LIGHT);
  lb.forEach((v, i) => expect(Math.abs(v - hex(bg)[i]!), `${name} bg`).toBeLessThanOrEqual(1.5));
  lf.forEach((v, i) => expect(Math.abs(v - hex(fg)[i]!), `${name} fg`).toBeLessThanOrEqual(1.5));
  expect(contrast(lf, lb)).toBeGreaterThanOrEqual(4.5);
  for (const d of DARKS) expect(contrast(resolve(f, d), resolve(b, d)), `${name} dark`).toBeGreaterThanOrEqual(4.5);
});

test("the pills and the info box use the tokens", () => {
  for (const tone of ["ok", "neutral", "attention"]) {
    const rule = new RegExp(`\\.ps-pill\\.is-${tone}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    expect(rule).toContain(`var(--ps-${tone}-bg)`);
    expect(rule).toContain(`var(--ps-${tone}-fg)`);
  }
  const info = /\.ps-info\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(info).toContain("var(--ps-info-bg)");
  expect(info).toContain("var(--ps-info-fg)");
});

test("the selected toggle pills and the info box's link use the accent tokens", () => {
  const rule = (sel: string) => new RegExp(`${sel.replace(/[.[\]="]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
  const pressed = rule('.ps-pair[aria-pressed="true"]');
  expect(pressed).toContain("var(--ps-accent-bg)");
  expect(pressed).toContain("var(--ps-accent-fg)");
  expect(rule(".ps-info-action")).toContain("var(--ps-accent-fg)");
});
