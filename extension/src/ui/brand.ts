// The Boardmate "Card Stack B" mark and the assistant's avatar as tiny inline SVG data URIs: no image
// request and no PNG to package. One module (one small chunk) for the chat's avatar, the mark and the
// theme check. Dark theme swaps the colours: a mint tile with teal cards.

/**
 * ADO's theme can't be read with prefers-color-scheme: the surface's lightness decides.
 * A transparent body (no theme applied yet) counts as light.
 */
export function isDarkSurface(): boolean {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(getComputedStyle(document.body).backgroundColor);
  if (!m || m[4] === "0") return false;
  const [r, g, b] = [m[1], m[2], m[3]].map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.4;
}

const TEAL = "#0f5e5a";
const MINT = "#bfe8dc";
const CREAM = "#f7f4ec";

/** [tile, top card, bottom card, ink (holes and smile)]. Dark theme: a mint tile with teal cards. */
const brandPalette = (dark = isDarkSurface()) => (dark ? [MINT, TEAL, TEAL, MINT] : [TEAL, MINT, CREAM, TEAL]);

const svgUri = (size: number, body: string) =>
  "data:image/svg+xml," +
  encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${size} ${size}'>${body}</svg>`);

const path = (d: string, fill: string) => `<path d='${d}' fill='${fill}'/>`;

/**
 * The assistant's avatar: the mark's cards on a circle, with a smile in place of the bottom hole.
 * The same drawing as design/logo/boardmate-avatar.svg (brand.test.ts compares them).
 */
const avatars = new Map<boolean, string>();

export function brandAvatar(dark = isDarkSurface()): string {
  // Built once per theme: the chat reads it on every render (every streamed delta).
  const cached = avatars.get(dark);
  if (cached) return cached;
  const [tile, top, bottom, ink] = brandPalette(dark);
  const uri = svgUri(
    128,
    `<circle cx='64' cy='64' r='64' fill='${tile}'/>` +
      path("M42 28H68a16 16 0 0 1 16 16a16 16 0 0 1 -16 16H42a6 6 0 0 1 -6 -6V34a6 6 0 0 1 6 -6Z", top) +
      path("M42 66H75a17 17 0 0 1 17 17a17 17 0 0 1 -17 17H42a6 6 0 0 1 -6 -6V72a6 6 0 0 1 6 -6Z", bottom) +
      path("M54 39H66a5 5 0 0 1 5 5a5 5 0 0 1 -5 5H54a5 5 0 0 1 -5 -5a5 5 0 0 1 5 -5Z", ink) +
      `<path d='M51 79q12.5 10 25 0' fill='none' stroke='${ink}' stroke-width='8' stroke-linecap='round'/>`,
  );
  avatars.set(dark, uri);
  return uri;
}

/** The Boardmate mark, the same drawing as design/logo/boardmate-mark.svg (brand.test.ts compares them). */
export function brandMark(dark?: boolean): string {
  const [tile, top, bottom, ink] = brandPalette(dark);
  return svgUri(
    256,
    path("M58 0H198a58 58 0 0 1 58 58V198a58 58 0 0 1 -58 58H58a58 58 0 0 1 -58 -58V58a58 58 0 0 1 58 -58Z", tile) +
      path("M84 56H136a32 32 0 0 1 32 32a32 32 0 0 1 -32 32H84a12 12 0 0 1 -12 -12V68a12 12 0 0 1 12 -12Z", top) +
      path("M84 132H150a34 34 0 0 1 34 34a34 34 0 0 1 -34 34H84a12 12 0 0 1 -12 -12V144a12 12 0 0 1 12 -12Z", bottom) +
      path("M108 78H132a10 10 0 0 1 10 10a10 10 0 0 1 -10 10H108a10 10 0 0 1 -10 -10a10 10 0 0 1 10 -10Z", ink) +
      path("M108 156H144a10 10 0 0 1 10 10a10 10 0 0 1 -10 10H108a10 10 0 0 1 -10 -10a10 10 0 0 1 10 -10Z", ink),
  );
}
