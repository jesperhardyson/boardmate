// Social images (Open Graph / X cards): one 1200×630 PNG per page, drawn after the build from what the built page
// declares. Base.astro points og:image at /og/<page>.png and puts the heading to draw in og:image:alt ("Boardmate for
// Azure DevOps: <heading>"); this integration finds those references in dist and renders each image with satori
// (layout and text as SVG paths, with the bundled Inter font) and sharp (SVG to PNG). If anything fails, the page gets
// a copy of the site-wide public/og-image.png instead, so the reference never breaks and the build never fails on it.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const OG_PREFIX = "/og/";
export const OG_ALT_PREFIX = "Boardmate for Azure DevOps: ";

const TEAL = "#0f5e5a";
const TEAL_DEEP = "#0a4441";
const MINT = "#bfe8dc";
const WHITE = "#ffffff";

function htmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith(".html") ? [path] : [];
  });
}

const unescapeHtml = (text) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** The social images the built pages reference: { file: "/og/….png", heading, eyebrow }. */
export function referencedImages(dist, site) {
  const images = new Map();
  for (const page of htmlFiles(dist)) {
    const html = readFileSync(page, "utf8");
    const src = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
    if (!src) continue;
    const path = new URL(src, site).pathname;
    if (!path.startsWith(OG_PREFIX)) continue;
    const alt = unescapeHtml(/<meta property="og:image:alt" content="([^"]*)"/.exec(html)?.[1] ?? "");
    const eyebrow = EYEBROWS[path.slice(OG_PREFIX.length).split("/")[0]] ?? "";
    const heading = alt.startsWith(OG_ALT_PREFIX) ? alt.slice(OG_ALT_PREFIX.length) : alt;
    images.set(path, { file: path, heading, eyebrow });
  }
  return [...images.values()];
}

/** The small label above the heading, by the page's first path segment. */
const EYEBROWS = { docs: "Documentation", legal: "Legal" };

const el = (type, style, children) => ({ type, props: { style, children } });

function card({ heading, eyebrow }, logo) {
  const size = heading.length > 48 ? 64 : heading.length > 28 ? 76 : 88;
  return el(
    "div",
    {
      width: 1200,
      height: 630,
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-between",
      padding: "72px 88px",
      backgroundColor: TEAL,
      backgroundImage: `radial-gradient(circle at 85% 20%, #2a8a80 0%, ${TEAL} 45%, ${TEAL_DEEP} 100%)`,
      color: WHITE,
      fontFamily: "Inter",
    },
    [
      el("div", { display: "flex", alignItems: "center" }, [
        {
          type: "img",
          props: { src: logo, width: 84, height: 84, style: { borderRadius: 20, border: `3px solid ${MINT}` } },
        },
        el("div", { display: "flex", flexDirection: "column", marginLeft: 26 }, [
          el("div", { fontSize: 40, fontWeight: 700, lineHeight: 1.1 }, "Boardmate"),
          el("div", { fontSize: 28, fontWeight: 400, color: MINT }, "for Azure DevOps"),
        ]),
      ]),
      el("div", { display: "flex", flexDirection: "column" }, [
        ...(eyebrow
          ? [el("div", { fontSize: 28, fontWeight: 700, color: MINT, letterSpacing: 2, marginBottom: 18 }, eyebrow.toUpperCase())]
          : []),
        el("div", { fontSize: size, fontWeight: 800, lineHeight: 1.1, letterSpacing: -1.5, maxWidth: 1024 }, heading),
      ]),
      el("div", { fontSize: 26, fontWeight: 400, color: MINT }, "boardmate.hardyson.se"),
    ],
  );
}

/** Renders every referenced image into dist. Returns { generated, fallback } counts. */
export async function renderImages({ dist, publicDir, site, logger = console }) {
  const images = referencedImages(dist, site);
  const fallbackFile = join(publicDir, "og-image.png");
  const fallback = (image, error) => {
    logger.warn(`og-images: ${image.file} uses the default image (${error?.message ?? error})`);
    const out = join(dist, image.file);
    mkdirSync(dirname(out), { recursive: true });
    copyFileSync(fallbackFile, out);
  };
  let render;
  try {
    const require = createRequire(import.meta.url);
    const { default: satori } = await import("satori");
    const { default: sharp } = await import("sharp");
    const font = (weight) => readFileSync(require.resolve(`@fontsource/inter/files/inter-latin-${weight}-normal.woff`));
    const fonts = [400, 700, 800].map((weight) => ({ name: "Inter", data: font(weight), weight, style: "normal" }));
    const logo = `data:image/png;base64,${readFileSync(join(publicDir, "logo.png")).toString("base64")}`;
    render = async (image) => {
      const svg = await satori(card(image, logo), { width: 1200, height: 630, fonts });
      return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
    };
  } catch (error) {
    for (const image of images) fallback(image, error);
    return { generated: 0, fallback: images.length };
  }
  let generated = 0;
  let failed = 0;
  for (const image of images) {
    try {
      if (!image.heading) throw new Error("no heading in og:image:alt");
      const png = await render(image);
      const out = join(dist, image.file);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, png);
      generated++;
    } catch (error) {
      fallback(image, error);
      failed++;
    }
  }
  return { generated, fallback: failed };
}

/** The Astro integration. */
export default function ogImages() {
  let site = "";
  let publicDir = "";
  return {
    name: "boardmate-og-images",
    hooks: {
      "astro:config:done": ({ config }) => {
        site = config.site ?? "";
        publicDir = fileURLToPath(config.publicDir);
      },
      "astro:build:done": async ({ dir, logger }) => {
        const dist = fileURLToPath(dir);
        if (!existsSync(dist)) return;
        const started = Date.now();
        const { generated, fallback } = await renderImages({ dist, publicDir, site, logger });
        logger.info(`${generated} social image(s) generated, ${fallback} default(s), in ${Date.now() - started} ms`);
      },
    },
  };
}
