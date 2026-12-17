// @vitest-environment node
import { test, expect } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
// The brand color is read from styles.css so the contrast tests follow it.
const BRAND = /--dt-brand:\s*(#[0-9a-f]{6});/i.exec(css)?.[1] ?? "";

test("--dt-link is mixed with the theme's text color so links are readable in dark theme too", () => {
  const decl = /--dt-link:\s*([^;]+);/.exec(css)?.[1] ?? "";
  expect(decl).toMatch(/^color-mix\(/);
  expect(decl).toContain("var(--communication-foreground");
  expect(decl).toContain("var(--dt-fg)");
});

test("the work item chips' type colors are mixed with the theme's text color so they reach contrast in both themes", () => {
  for (const kind of ["bug", "story", "task", "feature", "epic", "neutral"]) {
    const decl = new RegExp(`--dt-type-${kind}:\\s*([^;]+);`).exec(css)?.[1] ?? "";
    expect(decl, kind).toMatch(/^color-mix\(/);
    expect(decl, kind).toContain("var(--dt-fg)");
  }
});

test("the chips' status text uses color, not opacity, and has a visible focus indicator", () => {
  const meta = /\.wi-chip-meta\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(meta).not.toContain("opacity");
  expect(css).toMatch(/a\.wi-chip:focus-visible\s*\{[^}]*outline:/);
});

test("the chat log can scroll up: .chat-log doesn't have justify-content: flex-end", () => {
  // flex-end in an overflowing scroll container makes the start of the content
  // unreachable; anchoring to the bottom is done with margin-top: auto instead.
  const log = /\.chat-log\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(log).toContain("overflow-y: auto");
  expect(log).not.toMatch(/justify-content:\s*flex-end/);
  expect(css).toMatch(/\.chat-log\s*>\s*:first-child\s*\{[^}]*margin-top:\s*auto/);
});

// --- Error text with contrast in both themes ---

function hexRgb(h: string): number[] {
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function luminance(rgb: number[]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(rgb[0]!) + 0.7152 * lin(rgb[1]!) + 0.0722 * lin(rgb[2]!);
}
function contrast(a: number[], b: number[]): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** color-mix(in srgb, A p%, B) */
function mix(a: number[], b: number[], p: number): number[] {
  return a.map((v, i) => Math.round(v * p + b[i]! * (1 - p)));
}

test("--dt-error mixes brand red with the theme's text color and reaches 4.5:1 in light and dark theme", () => {
  const decl = /--dt-error:\s*([^;]+);/.exec(css)?.[1] ?? "";
  const m = /^color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, var\(--dt-fg\)\)$/i.exec(decl.trim());
  expect(m, decl).not.toBeNull();
  const red = hexRgb(m![1]!);
  const p = Number(m![2]) / 100;
  // Light: the fallback text color #1f1f1f on white. Dark: ADO's text color (≈ #e2e2e2;
  // #dedede as margin) and pure white, on #1e1e1e.
  expect(contrast(mix(red, hexRgb("#1f1f1f"), p), hexRgb("#ffffff"))).toBeGreaterThanOrEqual(4.5);
  for (const fg of ["#dedede", "#e2e2e2", "#ffffff"]) {
    expect(contrast(mix(red, hexRgb(fg), p), hexRgb("#1e1e1e")), fg).toBeGreaterThanOrEqual(4.5);
  }
});

test("error text (.chat-error, including the create card's) uses --dt-error, not --dt-brand", () => {
  const rule = /\.chat-error\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(rule).toMatch(/color:\s*var\(--dt-error\)/);
  expect(rule).not.toContain("--dt-brand");
});

test("a failed child status (.childgen-result.is-failed) uses --dt-error, not --dt-brand", () => {
  const rule = /\.childgen-result\.is-failed \.childgen-result-status\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(rule).toMatch(/color:\s*var\(--dt-error\)/);
  expect(rule).not.toContain("--dt-brand");
});

test("the pill and the model label use a theme color, never opacity on text", () => {
  const pill = /\.chat-context-pill\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(pill).toMatch(/color:\s*var\(--dt-link\)/);
  expect(pill).not.toContain("opacity");
  const model = /\.chat-model\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(model).toMatch(/color:\s*var\(--dt-tone\)/);
  expect(model).not.toContain("opacity");
});

// --- the suggestion cards' badges, toned text and addition block ---

/** The card's background: --dt-warm-soft (rgba(217,138,31,0.12)) over the page background. */
// The suggestion card's surface is the page background since the UX redesign (K1: neutral, not warm).
const cardBg = (bg: number[]) => bg;
// Light: #1f1f1f on #fff. Dark: ADO's text color (#dedede–#e6e6e6) and white on #1e1e1e.
const THEMES: [string, string, string][] = [
  ["light", "#1f1f1f", "#ffffff"],
  ["dark #dedede", "#dedede", "#1e1e1e"],
  ["dark #e6e6e6", "#e6e6e6", "#1e1e1e"],
  ["dark #fff", "#ffffff", "#1e1e1e"],
];

test("--dt-warn mixes a warm color with the theme's text color and reaches 4.5:1 on the card and the Replace badge in both themes", () => {
  const decl = /--dt-warn:\s*([^;]+);/.exec(css)?.[1] ?? "";
  const m = /^color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, var\(--dt-fg\)\)$/i.exec(decl.trim());
  expect(m, decl).not.toBeNull();
  const p = Number(m![2]) / 100;
  for (const [name, fg, bg] of THEMES) {
    const warn = mix(hexRgb(m![1]!), hexRgb(fg), p);
    const card = cardBg(hexRgb(bg));
    expect(contrast(warn, card), name).toBeGreaterThanOrEqual(4.5);
    // The badge's background: 12% --dt-warn over the card.
    expect(contrast(warn, mix(warn, card, 0.12)), `${name} badge`).toBeGreaterThanOrEqual(4.5);
  }
});

test("--dt-tone (toned text) mixes the text color with the background and reaches 4.5:1 on the card and the Append badge", () => {
  const decl = /--dt-tone:\s*([^;]+);/.exec(css)?.[1] ?? "";
  const m = /^color-mix\(in srgb, var\(--dt-fg\) (\d+)%, var\(--dt-bg\)\)$/.exec(decl.trim());
  expect(m, decl).not.toBeNull();
  const p = Number(m![1]) / 100;
  for (const [name, fg, bg] of THEMES) {
    const tone = mix(hexRgb(fg), hexRgb(bg), p);
    const card = cardBg(hexRgb(bg));
    expect(contrast(tone, card), name).toBeGreaterThanOrEqual(4.5);
    // The Append badge's background: 8% text color over the card.
    expect(contrast(tone, mix(hexRgb(fg), card, 0.08)), `${name} badge`).toBeGreaterThanOrEqual(4.5);
  }
});

test("the suggestion card's badges and toned text use tokens, not opacity", () => {
  const rule = (sel: string) => new RegExp(`${sel.replace(/\./g, "\\.")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
  expect(rule(".proposal-badge.is-replace")).toMatch(/color:\s*var\(--dt-warn\)/);
  expect(rule(".proposal-badge")).toMatch(/color:\s*var\(--dt-tone\)/);
  expect(rule(".proposal-tone")).toMatch(/color:\s*var\(--dt-tone\)/);
  for (const sel of [".proposal-badge", ".proposal-badge.is-replace", ".proposal-tone", ".proposal-current"]) {
    expect(rule(sel), sel).not.toContain("opacity");
  }
});

test("the addition block has a left border in the link color", () => {
  const rule = /\.proposal-addition\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(rule).toMatch(/border-left:[^;]*var\(--dt-link\)/);
});

test("K1: the suggestion cards are a neutral surface with a thin border and the brand's accent edge, radius 12, no own margin", () => {
  const rule = /\.proposal\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(rule).toMatch(/background:\s*var\(--dt-bg\)/);
  expect(rule).toMatch(/border:\s*1px solid var\(--dt-border\)/);
  expect(rule).toMatch(/border-left:\s*3px solid var\(--dt-brand-line\)/);
  expect(rule).toMatch(/border-radius:\s*12px/);
  expect(rule).not.toMatch(/--dt-warm/);
  expect(rule).not.toMatch(/margin:\s*10px/);
});

test("error text in the suggestion cards uses --dt-error (4.5:1 against the page, measured above)", () => {
  expect(/\.proposal \.chat-error\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/color:\s*var\(--dt-error\)/);
});

// --- Contrast of the card borders ---

test("--dt-warm-border mixes a warm color with the theme's text color and reaches 3:1 against the page in light and dark theme", () => {
  const decl = /--dt-warm-border:\s*([^;]+);/.exec(css)?.[1] ?? "";
  const m = /^color-mix\(in srgb, var\(--dt-warm\) (\d+)%, var\(--dt-fg\)\)$/.exec(decl.trim());
  expect(m, decl).not.toBeNull();
  const p = Number(m![1]) / 100;
  const warm = hexRgb(/--dt-warm:\s*(#[0-9a-f]{6});/i.exec(css)![1]!);
  for (const [name, fg, bg] of THEMES) {
    expect(contrast(mix(warm, hexRgb(fg), p), hexRgb(bg)), name).toBeGreaterThanOrEqual(3);
  }
  // --dt-warm itself doesn't reach 3:1 against white — that's why the border needs its own token.
  expect(contrast(warm, hexRgb("#ffffff"))).toBeLessThan(3);
});

test("the suggested value sits in a toned Suggested column, the current value in its own (K2)", () => {
  expect(/\.proposal-diff\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/grid-template-columns/);
  expect(/\.proposal-diff-col\.is-new\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/background:\s*color-mix\(in srgb, var\(--dt-hue-green\)/);
  expect(/\.proposal-diff-label\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/color:\s*var\(--dt-tone\)/);
});

test("composer (X3): the field has the brand's focus ring and the text box has no outline of its own; ~5 lines at most", () => {
  expect(/\.chat-input-row:focus-within\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/border-color:\s*var\(--dt-brand-line\)/);
  const ta = /\.chat-input-row textarea\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(ta).toMatch(/outline:\s*none/);
  expect(ta).toMatch(/max-height:\s*calc\(5 \* 22px/);
});

test("X1: timestamp and copy show on hover and on keyboard focus (focus-within), always on touch screens", () => {
  expect(/\.bubble-footer\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/opacity:\s*0/);
  expect(css).toMatch(/\.msg:focus-within \.bubble-footer/);
  expect(css).toMatch(/@media \(hover: none\)\s*\{\s*\.bubble-footer\s*\{\s*opacity:\s*1/);
  // The hidden attribute wins over .msg's flex (an outcome line while its card shows it).
  expect(/\.msg\[hidden\]\s*\{([^}]*)\}/.exec(css)?.[1]).toMatch(/display:\s*none/);
});

test("the chat's text box and Send button have the same single-line height so they line up", () => {
  const ta = /\.chat-input-row textarea\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(ta).toContain("box-sizing: border-box");
  expect(ta).toContain("min-height: var(--dt-input-h)");
  const btn = /\.chat-input-row > button\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(btn).toContain("height: var(--dt-input-h)");
  expect(btn).toContain("box-sizing: border-box");
});

// --- The toolbar: contrast for the pill and the model label ---

const LINK = "#0078d4"; // the fallback for --communication-foreground
const BARS: [string, string, string][] = [
  ["light", "#1f1f1f", "#ffffff"],
  ["dark #dedede", "#dedede", "#1e1e1e"],
  ["dark #e6e6e6", "#e6e6e6", "#1e1e1e"],
  ["dark #fff", "#ffffff", "#1e1e1e"],
];

test("the pill's text (--dt-link on a 12% toned background) reaches 4.5:1 in light and dark theme", () => {
  expect(/--dt-link:\s*color-mix\(in srgb, var\(--communication-foreground, #0078d4\) 65%, var\(--dt-fg\)\)/.test(css)).toBe(true);
  expect(css).toMatch(/\.chat-context-pill\s*\{[^}]*color-mix\(in srgb, var\(--dt-link\) 12%, transparent\)/);
  for (const [name, fg, bg] of BARS) {
    const link = mix(hexRgb(LINK), hexRgb(fg), 0.65);
    const tint = mix(link, hexRgb(bg), 0.12);
    expect(contrast(link, tint), name).toBeGreaterThanOrEqual(4.5);
  }
});

test("the model label's text (--dt-tone = 72% text color against the background) reaches 4.5:1 in light and dark theme", () => {
  expect(css).toMatch(/--dt-tone:\s*color-mix\(in srgb, var\(--dt-fg\) 72%, var\(--dt-bg\)\)/);
  for (const [name, fg, bg] of BARS) {
    expect(contrast(mix(hexRgb(fg), hexRgb(bg), 0.72), hexRgb(bg)), name).toBeGreaterThanOrEqual(4.5);
  }
});

test("the pill's hover tone (14%) reaches 4.5:1 in light and all dark themes", () => {
  expect(css).toMatch(/\.chat-context-pill:hover\s*\{[^}]*color-mix\(in srgb, var\(--dt-link\) 14%, transparent\)/);
  for (const [name, fg, bg] of BARS) {
    const link = mix(hexRgb(LINK), hexRgb(fg), 0.65);
    expect(contrast(link, mix(link, hexRgb(bg), 0.14)), name).toBeGreaterThanOrEqual(4.5);
  }
});

test("narrow iframe: the pill and New conversation don't wrap/shrink, only the model label is truncated with an ellipsis", () => {
  const shared = /\.chat-toolbar \.chat-context-pill,\s*\.chat-toolbar \.chat-new\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(shared).toMatch(/white-space:\s*nowrap/);
  expect(shared).toMatch(/flex-shrink:\s*0/);
  const model = /\.chat-model\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(model).toMatch(/text-overflow:\s*ellipsis/);
  expect(model).not.toMatch(/flex-shrink:\s*0/);
});

// --- code in the chat — syntax colors, label and code plate in a red bubble ---

/** The code plate in the assistant's bubble: --dt-code-bg (9% text color) over the bubble's
  * --dt-surface (2% black over the page). Also measured directly over the page. */
const codeBgs = (fg: string, bg: string) => [
  mix(hexRgb(fg), mix([0, 0, 0], hexRgb(bg), 0.02), 0.09),
  mix(hexRgb(fg), hexRgb(bg), 0.09),
];

test("the syntax colors (--dt-tok-*) are mixed with the text color and reach 4.5:1 on the code plate in both themes", () => {
  for (const kind of ["keyword", "string", "comment", "number"]) {
    const decl = new RegExp(`--dt-tok-${kind}:\\s*([^;]+);`).exec(css)?.[1] ?? "";
    const m = /^color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, var\(--dt-fg\)\)$/i.exec(decl.trim());
    expect(m, `${kind}: ${decl}`).not.toBeNull();
    const p = Number(m![2]) / 100;
    for (const [name, fg, bg] of THEMES) {
      const color = mix(hexRgb(m![1]!), hexRgb(fg), p);
      for (const plate of codeBgs(fg, bg)) {
        expect(contrast(color, plate), `${kind} ${name}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(css).toMatch(new RegExp(`\\.tok-${kind}\\s*\\{[^}]*color:\\s*var\\(--dt-tok-${kind}\\)`));
  }
});

test("the language label (--dt-tone) reaches 4.5:1 on the code plate in both themes", () => {
  expect(/\.code-lang\s*\{([^}]*)\}/.exec(css)?.[1] ?? "").toMatch(/color:\s*var\(--dt-tone\)/);
  for (const [name, fg, bg] of THEMES) {
    const tone = mix(hexRgb(fg), hexRgb(bg), 0.72);
    for (const plate of codeBgs(fg, bg)) expect(contrast(tone, plate), name).toBeGreaterThanOrEqual(4.5);
  }
});

test("the code plate in the user's brand-colored bubble (--dt-code-on-brand) gives white code text >= 4.5:1", () => {
  const decl = /--dt-code-on-brand:\s*([^;]+);/.exec(css)?.[1] ?? "";
  const m = /^color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, var\(--dt-brand\)\)$/i.exec(decl.trim());
  expect(m, decl).not.toBeNull();
  // The brand color and white text are the same in both themes.
  const plate = mix(hexRgb(m![1]!), hexRgb(BRAND), Number(m![2]) / 100);
  expect(contrast(hexRgb("#ffffff"), plate)).toBeGreaterThanOrEqual(4.5);
  // The plate is darker than the bubble, and tokens inherit the white text color there.
  expect(luminance(plate)).toBeLessThan(luminance(hexRgb(BRAND)));
  expect(css).toMatch(/\.msg\[data-role="user"\] \.code-block,?[^{]*\{[^}]*background:\s*var\(--dt-code-on-brand\)/);
  expect(css).toMatch(/\.msg\[data-role="user"\] \.code-block \[class\^="tok-"\][^{]*\{[^}]*color:\s*inherit/);
});

test("the type icon in the user's red bubble has a small white, rounded plate (a red Bug icon shows)", () => {
  const rule = /\.msg\[data-role="user"\] \.bubble \.wi-chip-type-icon\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(rule).toMatch(/background:\s*#fff(fff)?\s*;/i);
  expect(rule).toMatch(/padding:\s*1px/);
  expect(rule).toMatch(/border-radius:\s*2px/);
});

test("the field panel's context badge is muted text (--dt-tone, measured 4.5:1), not opacity and no click target", () => {
  const rule = /\.panel-context-badge\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(rule).toMatch(/color:\s*var\(--dt-tone\)/);
  expect(rule).not.toContain("opacity");
  expect(rule).not.toContain("cursor");
});

// --- source chips and the Sources row ---

test("the source chips' icon colors (--dt-src-*) are mixed with the text color and reach 3:1 (decoration) on the chip's plate in both themes", () => {
  for (const kind of ["wiki", "repo", "msdocs"]) {
    const decl = new RegExp(`--dt-src-${kind}:\\s*([^;]+);`).exec(css)?.[1] ?? "";
    const m = /^color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, var\(--dt-fg\)\)$/i.exec(decl.trim());
    expect(m, `${kind}: ${decl}`).not.toBeNull();
    const p = Number(m![2]) / 100;
    for (const [name, fg, bg] of THEMES) {
      const color = mix(hexRgb(m![1]!), hexRgb(fg), p);
      // The chip's plate (--dt-code-bg) both in the bubble and in the Sources row directly on the page.
      for (const plate of codeBgs(fg, bg)) expect(contrast(color, plate), `${kind} ${name}`).toBeGreaterThanOrEqual(3);
    }
    expect(css).toMatch(new RegExp(`\\.src-chip-${kind}\\s*\\{[^}]*--src-kind:\\s*var\\(--dt-src-${kind}\\)`));
  }
  expect(/\.src-chip-icon\s*\{([^}]*)\}/.exec(css)?.[1] ?? "").toMatch(/color:\s*var\(--src-kind\)/);
});

test("the source chip's text inherits the text color on --dt-code-bg, the title is truncated with an ellipsis and focus shows", () => {
  const chip = /\.src-chip\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(chip).toMatch(/background:\s*var\(--dt-code-bg\)/);
  expect(chip).toMatch(/max-width:/);
  const title = /\.src-chip-title\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(title).toMatch(/text-overflow:\s*ellipsis/);
  expect(title).toMatch(/overflow:\s*hidden/);
  expect(css).toMatch(/a\.src-chip:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--dt-link\)/);
  expect(css).toMatch(/a\.src-chip\s*\{[^}]*color:\s*inherit/);
  // Text color on the plate: the full text color against 9% text color — measure anyway.
  for (const [name, fg, bg] of THEMES) {
    for (const plate of codeBgs(fg, bg)) expect(contrast(hexRgb(fg), plate), name).toBeGreaterThanOrEqual(4.5);
  }
});

test("the Sources row's label and license text are --dt-tone (measured 4.5:1 against the page), not opacity", () => {
  for (const sel of ["\\.src-row-label", "\\.src-license"]) {
    const rule = new RegExp(`${sel}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    expect(rule, sel).toMatch(/color:\s*var\(--dt-tone\)/);
    expect(rule, sel).not.toContain("opacity");
  }
  for (const [name, fg, bg] of THEMES) {
    expect(contrast(mix(hexRgb(fg), hexRgb(bg), 0.72), hexRgb(bg)), name).toBeGreaterThanOrEqual(4.5);
  }
});

// --- The field panel's star and checked toggle ---

test("--dt-star (the favorite star) mixes yellow with the theme's text color and reaches 3:1 as an icon and 4.5:1 as text in both themes", () => {
  const decl = /--dt-star:\s*([^;]+);/.exec(css)?.[1] ?? "";
  const m = /^color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, var\(--dt-fg\)\)$/i.exec(decl.trim());
  expect(m, decl).not.toBeNull();
  const p = Number(m![2]) / 100;
  for (const [name, fg, bg] of THEMES) {
    const star = mix(hexRgb(m![1]!), hexRgb(fg), p);
    expect(contrast(star, hexRgb(bg)), name).toBeGreaterThanOrEqual(4.5);
    // A checked star sits on the card's background (--dt-bg).
  }
});

test("a checked toggle (.more-menu button.is-on) uses color tokens, not opacity, and has a visible focus indicator", () => {
  const on = /\.more-menu button\.is-on\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(on).toMatch(/color:\s*var\(--dt-fg\)/);
  expect(on).not.toContain("opacity");
  expect(css).toMatch(/\.btn-star:focus-visible[^{]*\{[^}]*outline:/);
  const star = /\.btn-star\.is-on\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(star).toMatch(/color:\s*var\(--dt-star\)/);
});

test("the More menu has no internal scrollbar and sits on top (position: absolute)", () => {
  const menu = /\.more-menu\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(menu).not.toMatch(/overflow(-y)?:\s*(auto|scroll)/);
  expect(menu).toContain("position: absolute");
});

// --- The field panel, new design: icon colors per field, pills, toolbar and model dot ---

/** A hue token: color-mix(in srgb, #rrggbb P%, var(--dt-fg)) → [rgb per theme]. */
function hueToken(name: string): (fg: string) => number[] {
  const decl = new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1] ?? "";
  const m = /^color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, var\(--dt-fg\)\)$/i.exec(decl.trim());
  expect(m, `${name}: ${decl}`).not.toBeNull();
  return (fg) => mix(hexRgb(m![1]!), hexRgb(fg), Number(m![2]) / 100);
}
/** The rule whose selector starts on its own line and is exactly `sel` (not a longer selector ending the same way). */
const ruleOf = (sel: string) =>
  new RegExp(`(?:^|\\n)${sel.replace(/[.[\]"=()-]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
const HUES = ["blue", "green", "amber", "red"] as const;

test("--dt-hue-* (field icons, type letters, diff, status) reach 4.5:1 against the page and against their 14% tone in both themes", () => {
  for (const hue of HUES) {
    const color = hueToken(`dt-hue-${hue}`);
    for (const [name, fg, bg] of THEMES) {
      const c = color(fg);
      expect(contrast(c, hexRgb(bg)), `${hue} ${name}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c, mix(c, hexRgb(bg), 0.14)), `${hue} ${name} ton`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("the field icon's box (32×32, radius 8) is toned by field with --dt-hue-* and a 14% background", () => {
  const base = ruleOf(".fp-icon");
  expect(base).toMatch(/width:\s*32px/);
  expect(base).toMatch(/height:\s*32px/);
  expect(base).toMatch(/border-radius:\s*8px/);
  const kinds: [string, string][] = [["desc", "blue"], ["ac", "green"], ["title", "amber"], ["repro", "red"]];
  for (const [kind, hue] of kinds) {
    const rule = ruleOf(`.fp-icon[data-kind="${kind}"]`);
    expect(rule, kind).toMatch(new RegExp(`--fp-hue:\\s*var\\(--dt-hue-${hue}\\)`));
  }
  expect(ruleOf('.fp-icon[data-kind="other"]')).toMatch(/--fp-hue:\s*var\(--dt-tone\)/);
  expect(base).toMatch(/color:\s*var\(--fp-hue\)/);
  expect(base).toMatch(/background:\s*color-mix\(in srgb, var\(--fp-hue\) 14%, transparent\)/);
  expect(base).not.toContain("opacity");
});

test("the neutral field icon (--dt-tone on a 14% tone) reaches 3:1 as an icon in both themes", () => {
  for (const [name, fg, bg] of THEMES) {
    const tone = mix(hexRgb(fg), hexRgb(bg), 0.72);
    expect(contrast(tone, mix(tone, hexRgb(bg), 0.14)), name).toBeGreaterThanOrEqual(3);
  }
});

test("pills: neutral in --dt-tone, Project/Organization template in --dt-link on a 12% blue tone (4.5:1 in both themes)", () => {
  expect(ruleOf(".fp-pill")).toMatch(/color:\s*var\(--dt-tone\)/);
  const custom = ruleOf(".fp-pill.is-custom");
  expect(custom).toMatch(/color:\s*var\(--dt-link\)/);
  expect(custom).toMatch(/background:\s*color-mix\(in srgb, var\(--dt-link\) 12%, transparent\)/);
  for (const [name, fg, bg] of BARS) {
    const link = mix(hexRgb(LINK), hexRgb(fg), 0.65);
    expect(contrast(link, mix(link, hexRgb(bg), 0.12)), name).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mix(hexRgb(fg), hexRgb(bg), 0.72), hexRgb(bg)), `${name} neutral`).toBeGreaterThanOrEqual(4.5);
  }
});

test("muted text in the cards and the list (description, the field chip, the menu's section labels) uses --dt-tone", () => {
  for (const sel of [".fp-desc", ".fp-chip", ".more-menu-label", ".fp-section"]) {
    expect(ruleOf(sel), sel).toMatch(/color:\s*var\(--dt-tone\)/);
    expect(ruleOf(sel), sel).not.toContain("opacity");
  }
});

test("an active star button in the toolbar: blue tone (--dt-link at 14%) and the icon reaches 3:1 in both themes", () => {
  const on = ruleOf(".fp-tool.is-on");
  expect(on).toMatch(/color:\s*var\(--dt-link\)/);
  expect(on).toMatch(/background:\s*color-mix\(in srgb, var\(--dt-link\) 14%, transparent\)/);
  for (const [name, fg, bg] of BARS) {
    const link = mix(hexRgb(LINK), hexRgb(fg), 0.65);
    expect(contrast(link, mix(link, hexRgb(bg), 0.14)), name).toBeGreaterThanOrEqual(3);
  }
});

test("the toolbar's buttons, the View segment, the sort options and Run have a visible focus ring", () => {
  for (const sel of [".fp-tool:focus-visible", ".fp-seg button:focus-visible", ".btn-play:focus-visible"]) {
    expect(css, sel).toMatch(new RegExp(`${sel.replace(/[.-]/g, (c) => `\\${c}`)}[^{]*\\{[^}]*outline:`));
  }
  expect(css).toMatch(/\.fp-radio:has\(input:focus-visible\)[^{]*\{[^}]*outline:/);
  expect(css).toMatch(/\.fp-search:focus-within[^{]*\{[^}]*outline:/);
});

// --- Run mode (the focus view): the AI badge, the diff, the skeleton and the streaming text ---

test("--dt-ai (the AI badge) mixes purple with the text color and reaches 4.5:1 on its 12% tone in both themes", () => {
  const ai = hueToken("dt-ai");
  const badge = ruleOf(".ai-badge");
  expect(badge).toMatch(/color:\s*var\(--dt-ai\)/);
  expect(badge).toMatch(/background:\s*color-mix\(in srgb, var\(--dt-ai\) 12%, transparent\)/);
  expect(badge).not.toContain("opacity");
  for (const [name, fg, bg] of THEMES) {
    const c = ai(fg);
    expect(contrast(c, mix(c, hexRgb(bg), 0.12)), name).toBeGreaterThanOrEqual(4.5);
  }
});

test("the Suggestion/Original tabs: unselected in --dt-tone (4.5:1, measured above), selected bold with a line in --dt-fg; visible focus ring", () => {
  expect(ruleOf(".run-tabs .tab")).toMatch(/color:\s*var\(--dt-tone\)/);
  const active = ruleOf(".run-tabs .tab.is-active");
  expect(active).toMatch(/color:\s*var\(--dt-fg\)/);
  expect(active).toMatch(/border-bottom-color:\s*var\(--dt-fg\)/);
  expect(ruleOf(".tab.is-active")).toMatch(/font-weight:\s*600/);
  expect(css).toMatch(/\.run-tabs \.tab:focus-visible,[^{]*\{\s*outline:\s*2px solid var\(--dt-link\)/);
});

test("the streaming text and the focus view's muted rows are toned with --dt-tone, not opacity", () => {
  for (const sel of [".run-stream", ".run-target"]) {
    expect(ruleOf(sel), sel).toMatch(/color:\s*var\(--dt-tone\)/);
    expect(ruleOf(sel), sel).not.toContain("opacity");
  }
});

test("the skeleton shimmers with --dt-skel/--dt-skel-hi and stays still with prefers-reduced-motion", () => {
  expect(css).toMatch(/--dt-skel:\s*color-mix\(in srgb, var\(--dt-fg\) \d+%, var\(--dt-bg\)\)/);
  expect(css).toMatch(/--dt-skel-hi:\s*color-mix\(in srgb, var\(--dt-fg\) \d+%, var\(--dt-bg\)\)/);
  expect(ruleOf(".run-skeleton span")).toMatch(/animation:/);
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.run-skeleton span\s*\{[^}]*animation:\s*none/);
});

// --- Break down work item (the generator): type chips, suggestion cards, fixed footer and results ---

test("the type letter (without an ADO icon) is toned with --dt-hue-* on a 14% tone — the letter reaches 4.5:1 as text", () => {
  const base = ruleOf(".cg-type-icon");
  expect(base).toMatch(/color:\s*var\(--cg-hue\)/);
  expect(base).toMatch(/background:\s*color-mix\(in srgb, var\(--cg-hue\) 14%, transparent\)/);
  for (const hue of HUES) {
    expect(ruleOf(`.cg-type-icon[data-hue="${hue}"]`), hue).toMatch(new RegExp(`--cg-hue:\\s*var\\(--dt-hue-${hue}\\)`));
  }
  // The measurement of --dt-hue-* against its 14% tone is in the test above (4.5:1).
});

test("selected type chip: blue tone (--dt-link 12%) and the text color reaches 4.5:1 on the tone; focus ring on the chip", () => {
  const on = ruleOf(".cg-chip.is-on");
  expect(on).toMatch(/background:\s*color-mix\(in srgb, var\(--dt-link\) 12%, transparent\)/);
  expect(on).toMatch(/color:\s*var\(--dt-fg\)/);
  for (const [name, fg, bg] of BARS) {
    const link = mix(hexRgb(LINK), hexRgb(fg), 0.65);
    expect(contrast(hexRgb(fg), mix(link, hexRgb(bg), 0.12)), name).toBeGreaterThanOrEqual(4.5);
  }
  expect(css).toMatch(/\.cg-chip:has\(input:focus-visible\)[^{]*\{[^}]*outline:/);
});

test("an unchecked suggestion is toned with color (--dt-tone), not opacity: 0.55 would give under 4.5:1", () => {
  const off = ruleOf(".cg-sug.is-off");
  expect(off).not.toContain("opacity");
  expect(ruleOf(".cg-sug.is-off .cg-title")).toMatch(/color:\s*var\(--dt-tone\)/);
  for (const [name, fg, bg] of THEMES) {
    // opacity 0.55 = the text color 55% over the background — under 4.5:1 in light theme.
    const faded = mix(hexRgb(fg), hexRgb(bg), 0.55);
    if (name === "light") expect(contrast(faded, hexRgb(bg)), name).toBeLessThan(4.5);
    const tone = mix(hexRgb(fg), hexRgb(bg), 0.72);
    expect(contrast(tone, hexRgb(bg)), name).toBeGreaterThanOrEqual(4.5);
  }
});

test("the suggestion's description is muted (--dt-tone) and the title field has a dashed bottom border and a focus ring", () => {
  expect(ruleOf(".cg-desc")).toMatch(/color:\s*var\(--dt-tone\)/);
  expect(ruleOf(".cg-subtitle")).toMatch(/color:\s*var\(--dt-tone\)/);
  expect(ruleOf(".cg-title")).toMatch(/border-bottom:\s*1px dashed/);
  expect(css).toMatch(/\.cg-title:focus-visible[^{]*\{[^}]*outline:/);
  expect(css).toMatch(/\.cg-desc:focus-visible[^{]*\{[^}]*outline:/);
});

test("the footer is fixed at the bottom with an opaque background (the text is measured against the page)", () => {
  const f = ruleOf(".cg-foot");
  expect(f).toMatch(/position:\s*sticky/);
  expect(f).toMatch(/bottom:\s*0/);
  expect(f).toMatch(/background:\s*var\(--dt-bg\)/);
});

test("the results: Created in --dt-hue-green, the error muted in --dt-tone; Failed still --dt-error", () => {
  expect(ruleOf(".cg-result-ok")).toMatch(/color:\s*var\(--dt-hue-green\)/);
  expect(ruleOf(".cg-result-error")).toMatch(/color:\s*var\(--dt-tone\)/);
  expect(ruleOf(".childgen-result.is-failed .childgen-result-status")).toMatch(/color:\s*var\(--dt-error\)/);
});

// --- The focus ring without :has() ---

test("the sort row's replacement ring and the removed built-in ring are only inside @supports selector(:has(*))", () => {
  const top = css.replace(/@supports[^{]*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "");
  // Outside @supports: the built-in ring is never removed, and :has() isn't used.
  expect(top).not.toMatch(/\.fp-radio input:focus-visible\s*\{[^}]*outline:\s*none/);
  expect(top).not.toMatch(/:has\(input:focus-visible\)/);
  expect(css).toMatch(/@supports selector\(:has\(\*\)\)\s*\{[^@]*\.fp-radio input:focus-visible\s*\{[^}]*outline:\s*none[^@]*\.fp-radio:has\(input:focus-visible\)\s*\{[^}]*outline:/);
});

test("the type chip has a visible focus indicator even without :has() (fallback with :focus-within)", () => {
  expect(css).toMatch(/@supports selector\(:has\(\*\)\)\s*\{[^@]*\.cg-chip:has\(input:focus-visible\)\s*\{[^}]*outline:/);
  expect(css).toMatch(/@supports not selector\(:has\(\*\)\)\s*\{[^@]*\.cg-chip:focus-within\s*\{[^}]*outline:/);
});

// --- the editor's warnings (since 2026-10-21 in templates-panel.css, which the drawer loads) ---

const adminCss = readFileSync(new URL("../prompts/templates-panel.css", import.meta.url), "utf8");
const adminRule = (sel: string) =>
  new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(adminCss)?.[1] ?? "";

test("the template editor's warnings (--dt-warn) and counter (--dt-tone) reach 4.5:1 on the form's surface in both themes", () => {
  expect(adminRule(".tmpl-warn")).toMatch(/color:\s*var\(--dt-warn\)/);
  expect(adminRule(".tmpl-count")).toMatch(/color:\s*var\(--dt-tone\)/);
  for (const sel of [".tmpl-warn", ".tmpl-count"]) expect(adminRule(sel), sel).not.toContain("opacity");
  const warnDecl = /--dt-warn:\s*color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, var\(--dt-fg\)\)/i.exec(css)!;
  const toneP = Number(/--dt-tone:\s*color-mix\(in srgb, var\(--dt-fg\) (\d+)%/.exec(css)![1]) / 100;
  for (const [name, fg, bg] of BARS) {
    // --dt-surface: rgba(0,0,0,0.02) over the page (ADO's callout color is just as close to the page).
    const surface = mix([0, 0, 0], hexRgb(bg), 0.02);
    const warn = mix(hexRgb(warnDecl[1]!), hexRgb(fg), Number(warnDecl[2]) / 100);
    expect(contrast(warn, surface), `${name} warning`).toBeGreaterThanOrEqual(4.5);
    // --dt-tone is computed against the page background, but read on the surface.
    const tone = mix(hexRgb(fg), hexRgb(bg), toneP);
    expect(contrast(tone, surface), `${name} tinted`).toBeGreaterThanOrEqual(4.5);
  }
});

// --- focus buttons, similar-marking and skeleton ---

const childgenCss = readFileSync(new URL("../childgen/childgen-extra.css", import.meta.url), "utf8");

test("Break down: the skeleton stays still with reduced motion, the focus buttons have a focus ring, tokens only", () => {
  expect(childgenCss).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.cg-skel-line\s*\{\s*animation:\s*none;/);
  expect(childgenCss).toMatch(/\.cg-focus-chips \.cg-chip:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--dt-brand-line\)/);
  expect(childgenCss).toMatch(/\.cg-similar\s*\{[^}]*color:\s*var\(--dt-tone\)/);
  expect(childgenCss).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i);
  // The shimmer reuses run mode's keyframes in styles.css.
  expect(css).toMatch(/@keyframes dt-shimmer/);
});

test("the Insights magic wand (in the panel) has the brand color; the mark's white lines on the brand fill reach 4.5:1", () => {
  expect(/^\.ic-wand\s*\{([^}]*)\}/m.exec(css)?.[1]).toContain("color: var(--dt-brand-line)");
  const mark = /\.bm-mark\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(mark).toContain("background: var(--dt-brand)");
  expect(mark).toContain("color: var(--dt-brand-fg)");
  expect(contrast(hexRgb(BRAND), hexRgb("#ffffff"))).toBeGreaterThanOrEqual(4.5);
});

test("the Insights pill: text in --dt-fg on a 12% warm tone, a warm border, a focus ring and a muted disabled state (no opacity)", () => {
  const pill = /\.fp-insights\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(pill).toContain("color: var(--dt-fg)");
  expect(pill).toContain("background: color-mix(in srgb, var(--dt-warm) 12%, var(--dt-bg))");
  expect(pill).toContain("border: 1px solid var(--dt-warm-border)");
  expect(css).toMatch(/\.fp-insights:focus-visible[^{]*\{[^}]*outline:/);
  const off = /\.fp-insights:disabled\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(off).toContain("color: var(--dt-tone)");
  expect(off).not.toContain("opacity");
  for (const [name, fg, bg] of THEMES) {
    expect(contrast(hexRgb(fg), cardBg(hexRgb(bg))), name).toBeGreaterThanOrEqual(4.5);
  }
});

test("the Insights row in the More actions menu is neutral: no red tone, the wand in the text color, the detail in secondary text", () => {
  const row = /\.more-menu \.more-menu-insights\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(row).not.toContain("--dt-brand");
  expect(row).not.toContain("background");
  expect(/\.more-menu-insights \.ic-wand\s*\{([^}]*)\}/.exec(css)?.[1]).toContain("color: var(--dt-fg)");
  // Like a regular menu row: no bold label.
  expect(/\.more-menu-insights-title\s*\{([^}]*)\}/.exec(css)?.[1] ?? "").not.toContain("font-weight");
  expect(/\.more-menu-insights-detail\s*\{([^}]*)\}/.exec(css)?.[1]).toContain("color: var(--dt-muted)");
});

test("the brand color is Boardmate's petrol and white text on it reaches 4.5:1", () => {
  expect(BRAND).toBe("#0f5e5a");
  expect(contrast(hexRgb(BRAND), hexRgb("#ffffff"))).toBeGreaterThanOrEqual(4.5);
});

test("--dt-brand-line (borders, focus rings, icons) mixes the brand color with the text color and reaches 3:1 against the page in all themes", () => {
  const decl = /--dt-brand-line:\s*([^;]+);/.exec(css)?.[1] ?? "";
  const m = /^color-mix\(in srgb, var\(--dt-brand\) (\d+)%, var\(--dt-fg\)\)$/i.exec(decl.trim());
  expect(m, decl).not.toBeNull();
  for (const [name, fg, bg] of THEMES) {
    const line = mix(hexRgb(BRAND), hexRgb(fg), Number(m![1]) / 100);
    expect(contrast(line, hexRgb(bg)), name).toBeGreaterThanOrEqual(3);
  }
});

test("the brand color is only used as fill: borders, focus rings, markers, icons and control accents use --dt-brand-line", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const src = new URL("..", import.meta.url).pathname;
  const cssFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith(".css") ? [p] : [];
    });
  const bad: string[] = [];
  for (const file of cssFiles(src)) {
    readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      if (/^\s*(outline|color|accent-color|border(-[a-z]+)*|box-shadow)\s*:[^;]*var\(--dt-brand\)/.test(line)) bad.push(`${file}:${i + 1}`);
    });
  }
  expect(bad).toEqual([]);
});

test("the work item panel has a minimum height, so the More menu and a few rows fit when ADO gives the group little room", () => {
  const panel = /\.fp-panel\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  const px = Number(/min-height:\s*(\d+)px/.exec(panel)?.[1]);
  expect(px).toBeGreaterThanOrEqual(240);
});

test("checkboxes and radio buttons everywhere use the brand accent (--dt-brand-line, 3:1 in all themes, measured above), not the browser's blue", () => {
  const rule = /input\[type="checkbox"\],\s*input\[type="radio"\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect(rule).toMatch(/accent-color:\s*var\(--dt-brand-line\)/);
});

test("the chat's list card: a neutral card (radius 12, no brand edge), muted text in --dt-tone that reaches 4.5:1 on the row's hover tone too", () => {
  const card = readFileSync(new URL("../chat/code-card.css", import.meta.url), "utf8");
  const rule = (sel: string) => new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(card)?.[1] ?? "";
  expect(rule(".code-card.wi-list")).toMatch(/border-radius:\s*12px/);
  expect(card).not.toMatch(/wi-list[^{]*\{[^}]*border-left/);
  expect(/\.code-wi-note,\s*\.code-wi-state,\s*\.code-wi-who\s*\{([^}]*)\}/.exec(card)?.[1]).toMatch(/color:\s*var\(--dt-tone\)/);
  expect(rule("a.code-wi-label:focus-visible")).toMatch(/outline:\s*2px solid var\(--dt-brand-line\)/);
  const hover = /mix\(in srgb, var\(--dt-fg\) (\d+)%, transparent\)/.exec(rule(".code-wi-row:hover"));
  expect(hover).not.toBeNull();
  for (const [name, fg, bg] of THEMES) {
    const rowBg = mix(hexRgb(fg), hexRgb(bg), Number(hover![1]) / 100);
    expect(contrast(mix(hexRgb(fg), hexRgb(bg), 0.72), rowBg), name).toBeGreaterThanOrEqual(4.5);
    // The title (--dt-fg) and the #id (--dt-link is measured in its own test) on the hover tone.
    expect(contrast(hexRgb(fg), rowBg), name).toBeGreaterThanOrEqual(4.5);
  }
});

test("the template drawer's project context link uses the link color, never the browser's (visited purple)", () => {
  for (const sel of [".td-context a", ".td-context a:visited"]) expect(adminCss, sel).toContain(sel);
  expect(adminRule(".td-context a,\n.td-context a:visited")).toContain("color: var(--dt-link)");
  expect(adminRule(".td-context a,\n.td-context a:visited")).toContain("text-decoration: none");
  expect(adminRule(".td-context a:hover")).toContain("text-decoration: underline");
  expect(adminRule(".td-context a:focus-visible")).toContain("outline: 2px solid var(--dt-link)");
});

test("a narrow work item panel hides the rows' field chip, so it isn't cut to one letter", () => {
  const block = /@media \(max-width: (\d+)px\)\s*\{\s*\.fp-row > \.fp-chip\s*\{([^}]*)\}/.exec(css);
  expect(block?.[2]).toContain("display: none");
  // The 3-column form gives the panel 240 px at 1000 px and 273 px at 1440 px. Next to the name (half the row), the
  // star (it keeps its room while hidden) and Run, the chip is cut to "D…" at both, so both hide it.
  expect(Number(block?.[1])).toBeGreaterThanOrEqual(273);
  expect(Number(block?.[1])).toBeLessThanOrEqual(320);
});
